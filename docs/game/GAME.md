# GAME.md: Sluice quick-start (read this first)

Sluice is a 2D browser mining game that lives in this site repo. It is **free forever,
public, and playable at `/grand-motherload.html`**. This file is the fast on-ramp; the
deep design docs are the other files in `docs/game/` (see the map at the bottom).

> New direction (2026-06-19): the game was pulled back out of the private `sluice-alpha`
> repo, simplified to a **single-town mining sandbox**, and shipped free on the site. The
> closed-source / Steam / multi-town / combat plans are parked behind feature flags, not
> built out. Do not "restore" them; do not treat a disabled system as a bug.

---

## The loop (what the game IS now)

The game is called Sluice. Leave the town unnamed for now. Use “town” or “home”
when giving directions, and leave the game title without a subtitle.

Mobile play is landscape only. Portrait shows a rotate screen and freezes gameplay
and held input. Returning to landscape restores play, while a manual pause stays
paused. Loading can continue behind the rotate screen. Build and test all mobile
views in landscape; portrait checks verify the orientation gate. Narrow desktop
windows retain their responsive layouts.
Landscape mobile uses the desktop presentation. Viewport size controls scale and
spacing, and touch controls keep 44px targets without changing the arrangement.
As of v29.10.0 the public link fills the visible phone viewport on entry.
The game fits inside display cutouts and resizes when browser bars move. Hold
the right pad to steer, fly or drill. A second finger can aim a selected tool.
The first gesture unlocks audio. The game can run without persistent storage,
in which case Pause warns that progress lasts only for this tab. The two v29
save slots (`sluice.hollow.v4.a` and `.b`) remain separate from v28 saves.

On iPhone, Full screen in the top right toggles directly while play continues.
Request native fullscreen on the tap. If unavailable, lift the game to the
page root as in v28. Where browser bars take space, give the document room
to scroll behind the fixed game and offer an upward swipe outside the canvas.
Only the browser can decide how far to retract its bars. Resize to the actual
visual viewport. Keep toolbar instructions under Pause → Full screen help.
A Home Screen launch skips both controls and uses a separate local save.

Run `node tools/sluice-orientation-smoke.mjs` after rebuilding. It exercises
the public page layout, changing toolbar height, rotation while paused and
rotation during an active bathhouse hose gesture.

**Valley map (v33.25.0)**. Click or tap the corner minimap or press M.
The mine pauses while you look. Drag to pan, scroll or pinch to zoom,
or use the arrow and plus/minus keys. Choose Whole valley (0) and select
a spot to inspect it. My rig (Home) centers the chart again. Routes holds
the winch lines, Amber root and field notes. M, Escape or the close button
returns to play. The map uses existing saved cuts and visited areas.
Run `node tools/sluice-map-smoke.cjs` with Playwright Core to check the
keyboard, mouse and touch controls after rebuilding.

With the drill mounted, Down drills on contact. In midair the rig falls under gravity until
you install Downward thrusters for $300 in Outfit or the town Workshop.
The purchase covers the mine and the Moon, survives recovery and resets
on New Game. Saves from before v29.10.1 start with the part unfitted.

Dig for ore, fly back to town, sell at the red store, refuel at the pumps
and upgrade the rig. The earth bin unlocks after $150 in ore sales. Each
drilled or blasted dirt or stone tile adds one scoop. Full bins leave extra
earth behind without using ore slots or blocking the drill.

At the Ore counter, Buy fits the next drill, cargo bay or fuel tank for the
price shown. The sale slip stays open, including any stacks you chose to keep.
Use Workshop to compare drill tiers or browse other parts. Run
`node tools/test-sluice-counter.cjs` with Playwright Core to check mouse, keyboard
and touch purchases and reload the saved rig.

Only Tier 5 Lift engines reach the Moon. Install them in the Workshop and
climb to 128 m. Lower tiers lose thrust at 64, 80, 96 and 112 m.
Momentum carries the rig a little higher before gravity brings it back.
Keep holding thrust for small bounces as the engines catch again.
For a higher bounce, let go, drop a few metres and hold thrust again.
The display keeps your highest point until you leave the upper atmosphere.
Existing saves on the Moon can finish the trip with any engines.

The Moon shares the rig's fuel tank. Driving, drilling and firing the jets
use fuel. Coasting and waiting are free. At 15% the gauge turns amber.
Choose Go home, press U or use B on a controller to leave from any depth.
At empty the rig returns automatically with its samples and pilots.
The trip home uses no fuel or reserve tanks. Roll right and stop on the
striped pad in town to fill up. Run `node tools/sluice-moon-check.mjs`
to check the trip and fuel costs.

The Rusty Wheel, Workshop Wheel and Carbide Tooth rotate on the axle
of a single arm. The first drum is the tier 4 Tungsten Drum. It adds
a braced mount and a counterweight, even on the starting hull. For
`drillModel(level).wheel`, reach ends at the axle. For drums it ends
at the cutting face. Resuming a saved cut preserves its old opening.

Hull plating changes the tracks independently of the tool. Hull 2 adds
a bronze drive wheel, hull 4 adds the heavy frame and hull 5 deploys a
curved guard while cutting. The guard is cosmetic. The mine, shop and
wrecks share the same parts in `206-miner-frame.js`, `207-drill-hardware.js`
and `210-player.js`. Run `node tools/sluice-cutter-check.mjs` and
`node tools/test-rig-hull.cjs` when changing them.

**Hull repair.** Buy a full repair at the Station Store's ore counter.
Each $1 repairs up to four missing hull points. Selling ore and buying
equipment leave damage unchanged. New plating adds its extra capacity.
Run `node tools/test-sluice-depot.cjs` and `node tools/test-sluice-counter.cjs`.

Each death scatters the cab, tracks, tool and exhaust pipe on the ground.
Dry pieces stay where they landed across saves. Dig below a piece and it
falls, then fades away. Water carries loose parts with the current.
You can drive through the wreckage. Carried ore and loose earth are lost for good.
You keep upgrades, stored bulk and sluice finds. Returning to town voluntarily
leaves no wreck. New Game clears them with the mine.

**Charges**. Buy them at the red store under Supplies. Face your target
and press 1 to throw a stick or 2 to throw a heavier bundle. On a phone,
open Items. Run for a longer throw. Bank a shot off a wall or a slime.
Stone gives the highest bounce. Soft ground cushions a landing. A fast
stick can skip off water before it sinks. Click or tap a
burning charge to fire it early. Drag from it in the direction of a throw
and release. The dotted line estimates the first bounce. The timer keeps
running while you aim. The air hose can roll a stick along a ledge.

A stick cuts one block. A bundle clears up to nine, leaves notches in
the banks and fires on a hard landing. The pressure wave can trigger
nearby fuses, lift water and grains, roll smoke, move slimes and shake
the sluice trays. Intact rock shields the far side. Try `?blasts=1` at
the east lake with 30 of each charge and saving disabled. Reload to reset.
Run `node tools/sluice-blast-check.mjs` after building.

**Open-air sluice**. Land on the striped grate left of town. Release and
press Down again to drop through. Hold P to transfer water from the miner
to the sluice. The blue gauges show both tanks. At 30 L, release P, set
Valve and tap P to start the water. Hold P again to dump dirt. The amber
gauge shows scoops remaining. Release to stop. The left stick button
works like P. Use Clean out or Shift+P for a partial load.
With an empty bin, tap P to tip the mats, then tap P to collect. Water and sediment
use the WebGPU Gold Sluice Box solver from Water, Smoke and Slime. Fly away
and keep digging while it runs. Fit up to two more trays below the first
three. See [PAYDIRT.md](PAYDIRT.md) for the solver, saves and checks. Use
`?cascade=1` to start on the platform with supplies and saving disabled.
Gusts and nearby jets can spill water over the front of the trays.
Stop the pump before takeoff or a storm and let the trays drain.
The loop shuts down at 10 L. Replace the shortfall before restarting.

**Bathhouse and fire room**. The bathhouse opens after $1,000 in total ore
sales. Older saves that already reached the previous $450 goal keep access.
Sky slimes land, meander to the banya, wait, soak in warm water, pay, and
become soft surface residents. Press V in town or tap Baths to enter.
W fills to 70 L, C drops fuel, F casts sparks and B
pumps the bellows. Drag a guest to lift and throw it, or sweep through the
water to stir. Fuel rack and Tools hold manual controls. The first rocky
visitor's six-second countdown starts once the bathhouse is open and the
rig has met its first foe. The standalone bathhouse starts it on arrival.
Dev mode starts with at least three soft residents on separate dry town spots,
including when enabled during play or after loading an existing save.
In v28.175, the left dev controls can clear every slime, add six soft residents
and two rocky visitors together (both kinds have eyes), clear all snow and
liquid (including stored material), toggle snowfall and smoke, and switch
between noon and midnight.
Hold WATER to spray continuously downward from the bottom of the miner.
Release, pause, changing scenes, rotating to portrait, or losing focus stops
the spray. Clearing fluids leaves existing pond pits dry for this session;
new snow and poured water still use them. The controls hide during menus and
appear only in dev mode. Short landscape viewports can scroll the controls.
The single-slime button also drops a soft resident with an eye.
Drag and toss softened residents, push them with the rig, or use the jets.
Bounded muscle effort and local terrain
grips move their soft bodies toward nearby destinations and up walls and ledges.
Loads, lost footing, and interference can defeat that effort. Elastic material
and interpolation between physics ticks keep the outline fluid.
They sense unsupported edges and turn before pits. A single googly eye follows each
body, which finds a new underside after rolling and varies its pace and stride.
Grabs and impacts break their grip. Ordinary play now uses local rig, terrain,
and resident contacts, physical handling, elastic material, bounded movement,
local jets and water, and eyes and sound driven by deformation and contact.
Existing saves and newly softened bath guests use the same model. `?softnext=0`
keeps the restored pre-v28.75 reference available for comparison.
An opt-in rig-contact comparison is available at `?softplay=1`, with repeatable
drops and pushes, an Original switch, and saves disabled. Add `&softhandling=1`
for the separate grab, swing, and throw comparison, `&softterrain=1` for
terrain contact while holding handling constant, or `&softmaterial=1` for
elastic response with the newer contact, handling, and terrain held constant.
The combined playground at `?softplay=1&softnext=1` offers selectable pair
contact, bounded movement effort, local jets and water, and deformation-led
eyes and contact sound. Nine repeatable scenes compare each checkpoint with
its predecessor, plus an Accepted reference switch. Saves remain off in the
playground. Ordinary play uses the complete model with normal saving.
See [RESIDENT_PHYSICS.md](RESIDENT_PHYSICS.md) for verification and limits.
Rocky visitors are capped at two outside
(including a carried guest) and two inside. See the bath-born resident section in
`BATHHOUSE_SERVICE.md` for physics and persistence. Enter the tower to see the full-width bath room. Its wide catenary tub has
a separate boiler on the left with a two-pass flue under the basin. Since v28.74, the firebox, fuel bunker,
bellows, flint, ash grate and actionable fire guidance stay in this same view.
Since v28.97, select an existing fuel or mineral from the rack, then click to
release the translucent cursor preview as a real piece. They collide, tumble, catch from neighboring fuel, glow,
and burn down to ash. Bellows increase heat and fuel consumption.
Landscape phones and desktop share the boiler and basin side by side.
The copper rim meets the waiting floor. The tool row below both keeps
44px touch targets. Visitors enter a warm bath
automatically and each nameplate tracks the guest's soak.
Press V in town to enter or leave. Brush and Paddle act on the bodies
and water. Build fits toys, upper pools, a reversible current and mineral
treatments. The rubber ducky floats in the main tub by default. Remove it
or put it back under Build > Play. Open Guests to see visits, tricks and
friendships. Use
`node tools/pack-hollow.mjs Bathhouse.html --bathhouse` after building to
open directly at the lodge with the valley accessible through Leave.
The hose outlet stays outside the copper even when dragged against the liner,
so a low aim still pours into the bowl.
Its ceiling stays in the physical main room; liquid previously poured into
hidden locked upper tubs returns to stored supplies on entry.
Since v28.63, a bounded WebGPU
reacting-flow solver transports fuel, oxygen, soot, steam and heat around the
actual coal polygons. Its reactions and heat exchanges drive combustion and
boiler output. See [FIRE_SIMULATION.md](FIRE_SIMULATION.md) for the material model,
quality tiers, fallback and verification.

Since v28.65, lost carbon weakens each coal's structure. Contact loads split
weakened pieces into physical fragments, and spent fuel leaves persistent ash
grains to sweep from the grate. The taller chamber exposes the rising flame.
Bath water now collides with the drawn curved liner in both liquid solvers.
Since v28.67, the bed holds 32 varied charcoal-shaped lumps, plus fracture
capacity to 48 pieces. Rear air supply, a finite starter pocket and radiance
reconstruction make the burning bed more visible without increasing the grid.
Since v28.80, the physical chamber is 896 by 256 world pixels. A broad, low
firebox and compact controls give the basin more room. Cast ironwork, hinges
and an ash drawer frame the opening. The copper tub rim follows the collision
curve with outward thickness. A bottom rail shows level, temperature and
the next action. Navigation mounts directly on the wall.
The tub's original catenary and water collision geometry are unchanged.
The boiler has its own steel lid, curved baffle and elliptical cheeks.
Coal, ash, pointer targets and GPU fire follow the same chamber outline.
The plain tub liner leaves guest trick stars to the guest book.
The single-room bath stays fixed under wheel and drag gestures; saved upper
floors scroll immediately, with no camera easing.

The forge has been retired. A reusable steel striker is supplied beside the
boiler for new and existing saves. Stone still sometimes drops durable flint
(guaranteed within twelve stone breaks). Flint and steel light the boiler
without being consumed. Drag the steel above the pile to cast sparks onto fuel.
Start with one piece for the first 70 L. More fuel increases heat output,
and cold neighbors ignite from nearby coals. Rake
spent ash to free space on the grate.

The fuel locker automatically keeps up to 24 ordinary coal when entering the
banya or selling at the station. Iron, surplus coal, and shiny ore sell normally.
Fuel, tools, existing stored iron, and retired forge work persist. Coal, amber,
methane ice and sulfur have distinct burns; copper and malachite tint hot flames
as recoverable additives. Three silos beside the building accept water, brine and legacy oil.
The hose also draws Nectar and Lumen directly from the rig. Spilled bath
water is permanently lost. A conserved thermal field couples the copper, real
fire output and shared water solver. Warm currents, boiling and mass-removing
evaporation replace the old bath smoke. See [BATH_THERMAL.md](BATH_THERMAL.md) and
[BATHHOUSE_STORAGE.md](BATHHOUSE_STORAGE.md). The
ceiling tools follow the mouse; click to grab or drop a guest and hold click
to pour. On touch screens, hold to pour, drag to aim and release to stop.
HOSE switches to a flexible nozzle with Jet and Shower patterns,
drawing the same stored water. Tap either active switch again to stow it.
Guest-specific recipes and night-only opening hours are not implemented.
See `BATHHOUSE_SERVICE.md` for controls, resource conservation, and verification.

Surface construction lots and pearl production remain retired. Existing garden
purchases are refunded and recovered water is stored at the bathhouse.

**Station Store deliveries.** The Workshop starts with drill, cargo and fuel.
Sell $50 in ore to unlock the Scoop. Select a tab marked NEW or open an
individual crate to reveal a delivery for free. Select Install or Buy separately.
The store remembers which crates you opened in this valley. An older save keeps
its previous selection. The next crate shows the remaining sales or depth goal.
Selling earth, spending cash and losing cargo have no effect on this progress.
The heated drill arrives by 165 m and the heat shield by 225 m.
The schedule lives in `313-deliveries.js`. Run `node tools/test-sluice-deliveries.cjs`
to check progression and migration. Open `?delivery=1` for a disposable visit
with NEW stock in all three departments and saving disabled.

The Scoop costs $65 once at the red store under Workshop. Press F or tap Scoop
to swap the drill for a suction hose that collects liquid, snow and resting
visitors under the rig. Switch back to mine. Dump releases the load and
returns the drill. Recovery keeps the purchase. New games and older saves
start without the part. Older saves keep their tank contents and passenger.

**Cast iron basins (v33.46.0)**. Play `?casting=1` for a disposable start
at a stepped bowl. Its tools, iron, coal, Nectar and Lumen are ready. Leave
off the parameter to return to the regular mine. Practice skips both save slots.

In a regular game the Scoop includes the crucible. Keep ordinary iron from
22 to 158 m and coal from 2 to 70 m. Boiler reserves work too. Cut a trough
with two closed banks. A five-block mouth and a three-block floor one row
lower make a useful first mould. Stop with the front tread over the lip.

1. Mount **Cast** (3), then **Smelt** (E). One iron and one coal make one
   batch. The iron melts at 1538 C. The fire lasts 45 seconds. A cold heel
   can be reheated with one coal.
2. Hold and sweep the stream over the near wall, bottom and far wall.
   Water quenches the metal to steam. Snow melts first. Keep clear of hot
   iron to protect the hull. Let the lining set. Red dashes mark bare rock.
   The green line estimates how high the cooled section can hold liquid.
3. Choose **Fill** (4) and drag to pour from the rig. Tap again to change
   minerals. Exposed rock absorbs these rare liquids. Digging through the
   floor can drop the iron and drain the stockpile. **Stow** (3), then
   **Scoop** (F) to recover the liquid. **Reclaim** (5) lifts cool iron
   below 325 C. Return to Iron and remelt the scrap with one coal.

The iron runs at 120 physics steps per second. The frozen surface feeds the
one-pixel bore masks on CPU and GPU. There is no fixed capacity or saved
container on a bowl. The survey samples its connected cross section every
four pixels and leaves room for small waves. A deposit, a carried load and
a released load keep separate histories. Released minerals park off camera
like other mine liquids. See [BATHHOUSE_STORAGE.md](BATHHOUSE_STORAGE.md).
Run `node tools/test-sluice-cast-melt.cjs`, `node tools/test-sluice-casting.cjs`
and `node tools/test-bath-silos.cjs`. The browser test takes `--cpu` for
the water fallback.

**Moving a casting (v33.47.0)**. Stow the Scoop, jet or casting tools
and drag a cold iron edge with a mouse or finger. The tongs lift the
connected piece, including any mineral or water held by its own walls.
Rock stays behind. A gap you left against the original mould can drain
when the casting comes free. Iron must cool below 325 C to lift.

- Ease the basin across the room to keep its contents. Flick and release
  to throw it. Use the mouse wheel, [ and ], or the two tilt buttons to
  pour. Press 0 or tap Level to straighten it. The second thumb can drive
  the rig or adjust the angle during a drag.
- Drag the iron onto the rig or choose **Pack** (6). Tap a piece first
  to pick it when several are nearby. The rack seals one load for travel
  through narrow tunnels. Its contents still belong to the basin.
- Choose **Place** (6) or drag the bundle from the rig. A green outline
  fits. Red means the rock, rig or another casting blocks the drop.
  Escape or Cancel leaves the load aboard. Gravity takes over on release.
  Mine away a supporting ledge to tip or drop a loose vessel.

Open `?carry=1` to try two filled vessels beside an open shaft to town.
This visit persists in `sluice.carry.v1.a` and `.b` in this browser. New
Game there resets only those slots. Leave the query off for the regular
valley, where the same controls work on your own cooled iron, including
existing castings. The older `?casting=1` practice still disables saves.

Motion, local fluid and browser checks are in
`tools/test-sluice-carry-motion.cjs`, `tools/test-sluice-carry-fluid.cjs`
and `tools/test-sluice-carry.cjs`. Run each with Node. The browser test
uses Playwright Core, an isolated profile and the testing browser. Add
`--cpu` to exercise the water fallback.

**Rig exhaust:** Store > Exhaust sells six selected smoke looks for in-game
cash, plus Prismatic, the $25,000 rainbow look. Stock exhaust is free. Purchase
once per save and switch owned looks live without resetting the game. Death
retains them; New Game starts a fresh collection. The rig's separate fluid
instance preserves ambient smoke settings. See [SMOKE_PRESETS.md](../SMOKE_PRESETS.md)
for prices, exported tuning, runtime integration and verification.

---

## Build & run

**Live performance panel (v28.169):** dev mode shows FPS and a plain explanation
of the measured cost, with an explicit unknown cause when the evidence is missing.
Major warnings stay in a session list until cleared. Click a warning to inspect
its retained worst frame; live recovery, older history and new warnings do not
replace the selected moment. Save 30s exports recent history and all retained
issues. Details holds graphs, timings and the manual recorder. The inspector
uses the game's steel HUD palette. See [PLAY_RECORDING.md](PLAY_RECORDING.md).

**Gameplay performance recording (v28.124):** F9 starts a local capture in the
ordinary game; F9 again stops and saves it. Play through the slowdown and its
recovery. Frames, inputs, snow/slime state, CPU costs and supported sampled GPU
pass timings stay in the trace. `?perfrec=1` enables the controls and starts
automatically. Keep the tab open until saving. See [PLAY_RECORDING.md](PLAY_RECORDING.md).

**Lake crossing (v33.23.0)**. Use `?drifts=2` for an unsaved start on the
snowy approach to the lake west of town. Drive right, drop into the
water and use the jets to fly back over the bank. The hull follows
the actual motion of the rig through each fluid step. Water curls
around the cab, powder parts under the tracks and loose flakes follow
the air as the miner passes. The Scoop is fitted in both practice starts.

**Wind and jet wash (v33.43.0)**. Fly low over the lake and tap the jets.
Each nozzle presses a hollow into the surface and rolls waves out to the
sides. Banking shifts the splash. Gusts push exposed water and carry spray
downwind. The water flows back when the jets stop. Solid ground shields
the water below it, and the bathhouse stays sheltered.

Run `node tools/sluice-water-wind.mjs` with Playwright Core. Repeat with
`--mobile` for landscape WebGPU and `--cpu` for the fallback. The test
holds the rig clear of the water to isolate the jets from hull contact.

**Driving over snow and sand (v33.18.0)**. Powder compresses under the
belt and rolls into a low ridge ahead of the rig. Sand shifts sideways
and piles up closer to the tread. Packed material carries more weight. A quick
jet tap lifts loose powder. Holding the jets scours a deeper hollow.
Take a crest at speed to carry momentum into
the air. Hold Down to press through to the dirt and drill. Up or Space
lifts off. New valleys start without a sandbank by the eastern lake.
Existing saves keep their terrain. Open `?drifts=1` for an unsaved drive
over sand and snow west of the lake with a fitted Scoop.
Drive either way and press F to scoop snow. Sand stays outside the tank.

**Particle weather:** The v29 valley opens with a brief snow front when
weather is enabled. The regular cycle includes sunshine, gathering clouds,
rain or snow, and 64 to 105 seconds of cloudy weather after snowstorms. Rain clouds clear after 30 to 60 seconds. Rain can
bring thunder and lightning. Existing rain
and snow saves join the mixed cycle while preserving their material and front.
Passing showers feed three finite stone-lined lakes. Drops become collectable
water, soak into dirt and town foundations, and fall down open shafts. See
[PARTICLE_RAIN.md](PARTICLE_RAIN.md) for storage and verification.
Snow uses independent grain contacts within the existing particle storage.
The same grains and velocities persist through lifting, flight and landing.
Full grain contact physics requires WebGPU.
Since v28.132, shorter snow predictions use two contacts per grain tick and
refresh shielding once per water quantum. At ordinary settings this reduces
ten contact solves to six per quantum while retaining every boundary solve.
On desktop, ordinary water and fire also require their GPU solvers. First-use
GPU startup gets up to sixty seconds per gate, with pending fire programs and
compilation times in the Loading report. Failure or device loss stops play and
save writes instead of selecting CPU fallback. Explicit `?cpuwater=1` and
`?cpufire=1` comparisons remain available for diagnostics.

On phones and tablets water and fire share a six-second WebGPU startup budget.
If a solver is unavailable, times out or loses its device during play, its CPU
fallback takes over automatically. On CPU the game uses simpler grid physics
for snow and limits catch-up steps in busy water scenes. It keeps the same
particles for scooping, pouring, thawing and saving.

Tracks, jets and blasts move the actual grains. Contact with water, warm rain
and clearing skies can thaw snow. Player proximity, foundations, jets and tools
add no heat. The scoop stores
and releases snow as snow. Down still reaches the dirt to drill. See
[PARTICLE_SNOW.md](PARTICLE_SNOW.md).

The game is ONE IIFE split into ordered fragments in `js/sluice/NNN-*.js`, concatenated into
`js/sluice.js` by `build-sluice.sh`. **Edit a fragment, never the bundle.**

```bash
./build-sluice.sh                 # rebuild js/sluice.js from the fragments
node --check js/sluice.js         # parse-check
python3 -m http.server 8000       # then open http://localhost:8000/grand-motherload.html
```

**Every change:** edit the fragment, run `./build-sluice.sh`, bump `GAME_VERSION` in
`js/sluice/000-head.js`, commit BOTH the fragment(s) and the rebuilt `js/sluice.js`. Push to
`main` deploys to the live site (GitHub Pages). Code style is invariant: `var` (not let/const),
single IIFE, no imports/modules, no build step beyond the `cat`. Match what is there.

**Verify (you cannot drive the RAF loop in a paused preview):** `node --check`, then a
headless boot is the reliable check. A working recipe: serve the repo, then drive headless
Chrome over CDP (`--headless=new --enable-unsafe-webgpu --use-angle=metal`) against
`grand-motherload.html?dev=1&nosave=1`, read the console + `window.gm`. A clean boot logs
`[regions] WORLD_COLS 320 ... 1 regions (1 towns, 0 zones)` and 0 errors. Dev mode (backtick,
or `?dev=1`) fits the full rig immediately. Run `node tools/test-sluice-dev.cjs` with
Playwright Core and Chrome for Testing to check equipment and save behavior.

---

## ACTIVE vs DISABLED systems (read before "fixing" anything)

The central feature-flag block is at the **top of `js/sluice/010-constants.js`**. It loads
before everything, and each flag is URL-overridable for a no-build spot-check.

| System | Flag | Default | Spot-check |
|---|---|---|---|
| Single town world | `SINGLE_TOWN` | **on** | `?multitown=1` brings back the wide 4-town world |
| Combat + rig auto-turret | `ENABLE_COMBAT` | off | `?combat=1` |
| No Man's Zone courses | `ENABLE_NMZ` | off | `?nmz=1` |
| Cross-town Trade Board | `ENABLE_TRADE_BOARD` | off | `?board=1` |
| Jello / slime soft bodies | `ENABLE_JELLO` | **on** (v25.59) | `?jello=0` boots without slimes |
| Bathhouse visitors | `ENABLE_BATH` | **on** | `?bath=0`; Options > Banya |
| Underground oil + pump | `ENABLE_OIL` | off | `?oil=1` |
| Ore refinement catalog | `ENABLE_REFINEMENT` | off | `?refine=1` |

A disabled system is **inert by design** (guarded with first-line early-returns in its own
functions; the code still compiles and keeps its gm levers). Missing enemies / zones / oil /
slimes are NOT bugs. Do not flip a flag to `true` and ship it without asking the owner.

**ACTIVE for the simple game:** worldgen (single town, 400 m, 6 layers, all 32 ores), drilling, fuel,
cargo, the surface station shop (Workshop, Supply Shelf and Exhaust), upgrades (drill/fuel/cargo/
hull/booster/dive/heat/shield/vert), bombs, the water/oil particle sim (water and mineral liquids), smoke,
bathhouse visitors and soft surface residents (`ENABLE_JELLO` on), fall damage (v25.59: `FALL_IMPACT_FX`
on, a bad drop can kill on bare rock), flight (ONE unified model everywhere since v25.49:
`flyTune` + the FLY FEEL presets), the night sky/weather/mountains/trees, audio (music + the
procedural SFX bank), save/respawn, the Great Seam endgame chamber, the Mineral Ledger,
and the Cargo hold (click Cargo or press I to pause the mine, inspect ore
and bulk samples, and check the expected pump sale).

**Retired wild slimes (v28.58):** glass slimes no longer spawn on pond banks or
underground. Loading an existing save removes their dormant tiles and live bodies.
Bathhouse visitors and round surface residents remain enabled and keep their saves.

---

## Fragments that matter for the simple game

(The full fragment map is in `docs/game/AGENTS.md`. These are the ones you will actually touch.)

| Fragment | What |
|---|---|
| `000-head.js` | IIFE open, `GAME_VERSION` |
| `010-constants.js` | **the feature-flag block**, TILE/GRAVITY/DRILL_SPEED, ORES table, liquid tunables |
| `015-regions.js` | **the single-town world**: `buildRegions()`, `TOWN_DEPTHS[0]`, `TOWN_LAYERS[0]`, `TOWN_ORES[0]` (the depth/layer/ore arc) |
| `020-state.js` | game state, the `shop` upgrade-cost arrays, pause overlay text |
| `030-worldgen.js` | terrain + ore-vein placement, surface ponds (low-end lake sizing), the Great Seam |
| `040-init-resize-resolution.js` | `init()`, `resize()`, fuel/cargo/hull/climb formulas |
| `045-loading.js` / `046-shader-warm.js` | the loading cover and the first-use GPU shader warm-up; give any new visual effect (a new gradient, clip, blend mode, particle or menu art) a representative draw in 046 so it compiles under the cover instead of stalling play |
| `047-save.js` | save/respawn (`SAVE_VERSION`) |
| `071-liquid-catalog.js` | fluid identities, conserved transfer, samples, and sky-slime liquid boundaries |
| `073-liquid-deposits.js` | finite mineral pockets, offscreen liquid storage, and liquid persistence |
| `073-bath-interior.js` | wide bath room, curved vessel, side boiler rendering and hit geometry |
| `074-bath-tools.js` | ceiling claw and flexible hose, pointer ownership, physical guest handling, conserved water emission |
| `074-bath-service.js` | visitor queue, temperature admission, floor drain, payments, and migration |
| `074-bath-silos.js` / `074-bath-thermal.js` | conserved typed liquid storage, copper/water heat, convection, evaporation and steam |
| `077-hearth-materials.js` / `078-hearth-interaction.js` | existing fuels and additives, exact cursor previews, hand-struck sparks and travelling grate |
| `077-hearth-physics.js` / `078-hearth-art.js` / `078-hearth-room.js` | physical coal beds, combustion visuals, direct boiler controls and the shared bath layout |
| `078-hearth-station.js` | shared bath/firebox viewport, responsive fuel controls and live burn readings |
| `079-forge-resources.js` | reserved coal, durable flint, supplied steel, and legacy supply persistence |
| `076-carry-body.js` / `076-carry-motion.js` | connected iron, contact, rigid motion, ledge support and saved poses |
| `076-carry-fluid.js` | trapped parcels, portable pressure grid, sloshing, spilling and release into the mine |
| `076-carry-hand.js` / `076-carry-render.js` / `312-carry-hud.js` | tongs, rack, placement, tilt and touch controls |
| `076-cast-melt.js` / `076-cast-render.js` | iron flow, thermal contact, freezing, splash, solid crust and illumination |
| `076-cast-basin.js` / `076-cast-survey.js` | collision mask, released mineral parcels, seepage and capacity estimate |
| `076-cast-rig.js` / `312-cast-hud.js` | crucible, fuel, controls and live readings |
| `075-liquid-tool.js` / `076-siphon-audio.js` | aimed siphon, fluid chambers, one passenger, touch controls, and sound |
| `053-pause-menu.js` | native pause/options/controls navigation and settings; `sluice-menu.css` holds the scoped menu layout |
| `060-shop-logic.js` | buy/sell logic, `drillBlockReason` (the heat/drill gates), the auto-sell reveal |
| `245-ui-kit.js` | the reusable modal kit: fizzed-world backdrop + the catalog modal (tabs/list/detail/action) |
| `250/270/275/280-shop-*.js` | the STORE modal spec + routing (250) and its workshop, exhaust and shelf item builders (270/275/280) |
| `190-smoke-webgl.js` / `191-rig-exhaust.js` / `195-exhaust-catalog.js` | independent smoke solver instances, live rig exhaust adapter, cosmetic catalog, ownership and persistence |
| `297-cargo-manifest.js` / `298-cargo-art.js` | ore and bulk trays, pump value, inspection controls, specimen art and scale |
| `079-track-contact.js` / `159-sand.js` | Support, traction, suspension, the practice sandbanks and the disposable driving start |
| `080-update-camera.js` | movement, drilling, fuel burn, the one flight integrator, the SFX shims |
| `157-particle-rain.js` / `158-rain-lakes.js` / `159-snow-*.js` | physical weather, finite lakes, granular snow and melting |
| `156-render-planet.js` | pixel-art continents and oceans below the sky horizon, lit by the existing day/night cycle |
| `165-render-trees.js` / `166-render-surface-boulders.js` | open woodland and scattered surface stones, derived from supporting terrain |
| `167-surface-turtle.js` / `206-rare-bird.js` | rare surface visitors: a tiny walking turtle and a larger solitary white heron |
| `340-jello.js` | slime soft bodies, continuous gel rendering, and the topology-independent actor-intent seam |
| `347-slime-locomotion.js` / `347-surface-slimes.js` / `349-slime-touch.js` | bath-born gel residents, muscle waves, breakable wall grips, roll-relative posture, googly eyes, mouse/touch grip, rock contacts, and saves |
| `348-sky-slimes.js` | clay meteor arrivals, elastic rebounds, eye animation, capture, and persistence |
| `350-gameloop-boot.js` | the game loop + boot |
| `360-gm-facade.js` / `370-gm-panel.js` | `window.gm` live tuning (toggle `L` in dev) |

---

## Live tuning + dev hotkeys

Press backtick to toggle **dev mode**. It fits every Workshop part at the
highest tier, including the Scoop, Monsoon turbine, pearl seeker and rescue
winch. The rig gets the Storm coil and valley abilities. The sluice has five
trays, and every exhaust and bath treatment is available. Fuel, hull, cash,
shells, plates and supplies refill. Ore space stays available for mining.

Press **F** for the Scoop, **X** for the jet, **C** to chill the jet, **U** to
winch home and **K** for Defenses. **Y** operates the spillway. **Shift+Y**
adds a sample haul that fits the remaining space. On small screens, tap
**DEV** to open the scene controls and performance panel. **DEV OFF** or
backtick restores the regular equipment, wallet, ore and tank. Changes to
the world still save. Use `?dev=1&nosave=1` for a disposable mine.

Inside the banya, dev mode supplies unlimited selectable fuel, liquid and ignition
tools. Prepare and Guest controls and their T/G shortcuts are removed. Backtick
also works inside the banya.
**L** opens the tuning panel. **Shift+K** cycles smoke optimizations.
**Z** zooms. The **+ SOFT** button drops a slime above the rig. From the console, `gm.get('group.lever')` /
`gm.set('group.lever', v)` change anything live; the groups you will reach for most are
`water.*` (the liquid sim, see TUNING.md §2), `light.*` (fog of war), `weather.*`, `fly.*`
(mode + feel), `trees.*`, `haze.*`. Boot levers: `?nosave=1` (fresh world, no save), `?dev=1`,
the feature-flag overrides above (`?multitown=1` etc.), `?ponds=wide` or `?ponds=deep` (the
pause > Options > World pond style, for a fresh world), and the water harness
`?pondtest=1..4` + `?wdbg=NAME:V,...`.

## Audio

`js/audio.js` is wired end to end. Music lives in `assets/music/*.m4a`.
`assets/sfx/` contains 222 original layered sounds across 116 manifest keys, including
AAC one-shots, a PCM bath bell and seamless PCM loops. Rebuild the bank with
`python3 tools/audio/build-sfx.py`. The generator needs Python, NumPy, and
macOS `afconvert`; the game has no added runtime dependency.

See `assets/sfx/README.md` for tuning, sources, and the browser verification
command. Master, Music, Sound effects and Ambience controls live in Pause > Options. New players
start at moderate volume after their first gesture; saved mute settings win.
`docs/game/SFX_BIBLE.md` remains the design reference. Its earlier empty-bank
notes and historical release plans describe the old state.

---

## The design docs (in `docs/game/`)

`AGENTS.md` (the full fragment map + section index + invariants), `BALANCE.md` (the economy
model), `TUNING.md` (every visual/perf lever), `BACKGROUND_STYLE.md` / `BUILDING_STYLE.md` /
`UI_STYLE.md` / `PIXEL_ART.md` (art bibles), `MINERALS_BIBLE.md` (ores), `MUSIC_BIBLE.md` +
`MUSIC_PROMPT_SYSTEM.md` / `SFX_BIBLE.md` + `SFX_PROMPT_SYSTEM.md` (audio), `ECONOMY_BIBLE.md`
/ `ITEM_DESIGN_BIBLE.md` / `SHOP_PSYCHOLOGY.md` / `WORLD_DESIGN.md` (systems), `EXPANSION_PLAN.md`
(the parked multi-town/combat plan, behind the flags). Read the relevant one before deep work.
