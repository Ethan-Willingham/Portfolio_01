# Dirt, stone and the open-air sluice

The sluice is part of the valley as of v33.4.0. It runs in the same scene as
the rig, weather and ponds. Ore refinement stays disabled.

## Play

Fly left from the red store. The striped grate beside the high tank
supports the rig from day one. Fly up through it and descend onto it.
The tracks brake on contact, even during a diagonal descent. If you held
Down to land, release it and press again to drop through. The camera follows
the rig at your chosen zoom as you approach, land and fly away. On small
screens the lower trays can be out of view.

Sell $150 of ore at the store to unlock the controls and the earth bin.
Older valleys with the mill already open keep access.

The gauges beside Fuel and Hull follow the rig. **Dirt** counts scoops
on board and leaves out stored earth. **Tank** shows the shared capacity
of all chambers. Water fills from the left in blue. The white mark shows
how much water the sluice still needs. It moves after a partial transfer
and disappears once the circuit has 30 L. The **Sluice** button shows
the water in the high tank, so its level drops while water runs down the
trays. On the grate the platform gauges take over.

1. Drill or blast dirt and stone. The bin holds 36, 54, 80, 112, 164, 240 or
   360 scoops by cargo level. A full bin leaves extra earth behind. Ore has its
   own slots. The fuel pad leaves the bin alone. The store pays $2 per raw scoop.
2. Fit the $65 Scoop in the Workshop. Press F or tap Scoop and drive over
   a pond. Park on the grate, clear of the pipe on the left. Hold P, the
   left stick button or **Hold to fill**. Watch the blue gauges as water
   leaves the miner and fills the sluice. Release to stop. Partial fills
   count. A full 30 L transfer takes under a second.
3. Set **Valve** before or during a wash. Drag the slider from 0 to 150%
   (default 50%), press `[` or `]` for 5% steps, tilt the right stick
   sideways or drag the red wheel vertically. At 30 L, tap **Start water**,
   P, the left stick button or the red wheel. **Stop water** and the red
   wheel let you stop the flow without losing the setting. Wide screens
   show the estimated rate in litres per second before starting and the
   measured rate while running. Setting the valve to zero also stops the
   hatches. Set it above zero and start water again to resume.
4. Hold P, the left stick button or **Hold to dump** to open the hatches.
   The amber gauge tracks the scoops left. Release to close the hatches.
   Grains in the air keep falling. The miner empties its own bin first,
   then feeds stored dirt. Take off at any time.
5. Watch the count in the grooves. Grains can settle, wash loose and
   settle again. Choose Clean out, press Shift+P or click the right stick
   after releasing the hatches. P also cleans out when the bin and stored
   dirt are empty. The valve shuts, the trays drain briefly and the mats
   tip toward you in sequence. Gold and sand slide into the long pan below.
   The valve returns to its previous setting when the mats reset. Use
   Finds to inspect the catch. Collect pays once. Misses return to
   storage with their identities intact. Each catch earns 3 L in the separate
   spillway cistern up to capacity. Y releases that reward over the shaft.
6. The rack starts with three trays. Between loads, add a fourth for $450
   and a fifth for $1,200. The rig rises with the grate. Each purchase places
   another physical tray below the outlet and keeps the current water.

Open `grand-motherload.html?cascade=1` for a disposable run on the grate with
the Scoop, 35 L aboard, a mixed bin and enough cash to try both upgrades. Collecting
replenishes an empty sample bin in this preview. Loading and saving regular
valleys are disabled in that tab.

## Wind and spills

Check the wind beside the clock before starting a wash. A strong gust can
carry water over the front rail. Flying low over the trays can do the same,
especially above the inlet. Stop water early and let the trays drain before
takeoff. Water in both tanks stays protected.

The platform shows the shortfall separately from the tank level. The pump
can keep running after a spill. It stops at 10 L remaining in the circuit
and closes the dirt hatch. The load and pan stay yours. With the pump off,
hold P to replace just the missing water and release before starting again.
Water still on the trays counts toward the 30 L charge.

## Physics and rendering

The valley and this rack have independent instances of `liquid-wgpu.js`.
The second instance uses a smaller fixed domain, its own clock and its own
transparent render canvas. Its material settings come from the
[Gold Sluice Box](../WATER_MACHINES.md#gold-sluice-box) scene definition.
Both pages use `liquid-material-slip-wgpu.js` for shared pressure, drag,
grain contacts, APIC momentum and swept bed collisions. The game and demo
also share `wss-water-feed.js` for the inlet and water controls. Native
WebGPU is required for this machine. If initialization fails, Retry water
keeps the charge and pending minerals intact.

The engine takes 120 steps per native second. One active second advances
1.55 native seconds at the demo's normal playback. Gravity is 250 local
units per native second squared. The vertical inlet speed is 110, with
the demo's small ripple across the opening. The valve at 100% admits
1,800 parcels per native second while the tank has water. The slider meters
volume and leaves the inlet speed and gravity alone. The hatch opens in
0.28 seconds and shuts in 0.19. At full opening it releases the demo's
120 grains per native second across seven lanes, with each pass starting
in a different lane. Gold, magnetite and quartz
use the demo's densities and contact rules. There is no prescribed speed
along a tray, timed recovery, or forced transit to the next tray.

Each 288-unit aluminum run has a grade of 0.128 and three raised 6 by 6
riffles. Five smaller rubber ribs, each 2 units wide and 3 high, sit
around each riffle. Water and grains collide with all six bars. The solver
reflects alternating beds and uses the same geometry as the drawing.
The end frame contains the flow along each run. Below the last opening,
the screen intercepts parcels. The pump credits the tank as each water
parcel reaches the screen. The tank and return pipe use volume accounting.
The game divides the 30 L charge into 18,000 parcels. Flow can surge or
pause if the tank empties before water returns. Closing the inlet leaves
liquid already on the rack free to drain or pool.

The cascade solver applies wind and nozzle forces to the water phase.
The side view estimates spray across the front from moving, aerated water
above the ten-unit rail. Each six parcels lost make one 0.01 L drop in the
valley. The drop can be scooped until it soaks away. The saved charge
contains the high tank plus the water still on the rack.

The live count samples a delayed position mirror. Clean out shuts the
inlet for 0.85 seconds before taking an exact GPU snapshot with the demo's
`wss-sluice-transfer.js`. The mat carries only grains in the five open
grooves per riffle, up to the 3-unit rib height. The remaining grains drain
over the underlying tray or return to storage when the rack resets.

The demo models a side section, so a grain has no measured position
across the tray. For the sideways motion the game assigns each lifted
grain a repeatable position across the 44-unit width. Each insert rotates
75 degrees about its near rail. A fixed 120 Hz step applies gravity,
friction, groove walls, a hinged lip and bounces against the folded pan.
The hinge mechanism sets the angle. A mineral enters the pan count on
impact. Real operators [rinse the mats and pan the concentrate](https://www.pioneermining.com/guides/sluicing-101/).
Here Collect handles that last separation. The native solver keeps the
water and loose sediment moving throughout the turn.

The rack keeps running off screen. Pausing, inactivity, portrait mode and
scenes that suspend the valley stop the clock. There is no offline progress.

## Material identity and saves

`171-pay-dirt.js` defines the 18 materials, their prices and weights. Each
scoop contributes one mineral inclusion. The seeded sequence fixes the
identity only. Packet motion determines recovery. Each scoop leaves stock
as its inclusion exits the hatch. Short bursts share a pan and keep the
remaining stock intact. On a reload the solver can group identical
inclusions from the same material into a packet for large pending loads. The inventory tracks the
full count. Rewashing tailings never advances the roll counter. Recovered
ores enter the ledger and special specimens stay in Finds.

| Depth in metres | Dirt | Broken stone |
|---|---|---|
| 0 to 59 | Topsoil | River gravel |
| 60 to 129 | Red clay | Shale |
| 130 to 199 | Ochre silt | Quartz gravel |
| 200 to 269 | Glacial silt | Froststone grit |
| 270 to 339 | Volcanic ash | Basalt grit |
| 340 to 549 | Mantle dust | Crystal grit |
| 550 to 759 | Shell marl | Coquina |
| 760 to 989 | Blue rock flour | Ice grit |
| 990 to 1199 | Star dust | Impact glass |

Saves keep the water charge, valve setting, whether the pump is running,
tray count, pan, resolved misses and reserved lots. Reload primes the
loop from its saved charge and feeds unresolved minerals back through
the inlet. Pause, focus loss, rotation and leaving the grate stop
transfers and close the hatches. Held inputs never persist. Particle
coordinates are transient.
A running legacy wash migrates with its water. Ready legacy pans retain
their quoted prices. Recovery loses only carried earth. A new valley
resets the entire rig, pan and collection.

## Verification

After rebuilding, run the following in the site root.

```sh
node tools/test-sluice-paydirt.cjs
node tools/test-sluice-paydirt-save.cjs
node tools/test-sluice-depot.cjs
node tools/sluice-footing-check.mjs
node tools/sluice-deck-smoke.cjs
node tools/sluice-paydirt-smoke.mjs
node tools/sluice-spill.mjs
node tools/sluice-spill.mjs --mobile
PAD_ONLY=1 node tools/sluice-paydirt-smoke.mjs
LAYOUT_ONLY=1 node tools/sluice-paydirt-smoke.mjs
node tools/sluice-orientation-smoke.mjs
```

Unit checks use explicit catch and miss fixtures. Browser checks use real
WebGPU particles in an isolated profile. They compare the configuration
with the demo, observe all trays and the return screen, verify conservation,
and exercise cleanout, saves, offscreen flow, mobile rotation and pause.
