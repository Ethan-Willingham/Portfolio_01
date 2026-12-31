# Dirt, stone and the open-air sluice

The sluice is part of the valley as of v33.4.0. It runs in the same scene as
the rig, weather and ponds. Ore refinement stays disabled.

## Play

Fly left from the red store. The striped grate beside the high tank
supports the rig from day one. Fly up through it and descend onto it.
The tracks brake on contact, even during a diagonal descent. If you held
Down to land, release it and press again to drop through. Wide zoom frames
the rack on landing. Close zoom lets you follow individual grains.

Sell $150 of ore at the store to unlock the controls and the earth bin.
Older valleys with the mill already open keep access.

1. Fit the $65 Scoop in the Workshop. Press F or tap Scoop to switch tools,
   then drive over a pond to collect water. Land and press P, tap Fill tank
   or click the left stick. Partial fills count. Only water transfers, up to
   30 L. The pump starts at full charge and runs even with an empty bin.
2. Drill or blast dirt and stone. The bin holds 36, 54, 80, 112, 164, 240 or
   360 scoops by cargo level. A full bin leaves extra earth behind. Ore has its
   own slots. The fuel pad leaves the bin alone. The store pays $2 per raw scoop.
3. Land again and press P or tap Dump. The whole bin and any stock left
   at the sluice enter the hopper. Take off at any time. Tap Valve to cycle
   through the demo's flow settings in 25% steps from off through 150%.
   The starting setting is 50%. This changes the amount of water admitted,
   leaving gravity, time and the velocity at the mouth alone.
4. Watch the count in the grooves. Grains can settle, wash loose and
   settle again. After the hopper empties, choose Clean out with P or the
   platform button. The valve shuts, the trays drain briefly and the mats
   tip toward you in sequence. Gold and sand slide into the long pan below.
   The valve returns to its previous setting when the mats reset. Use
   Finds to inspect the catch. Collect pays once. Misses return to
   storage with their identities intact. Each catch earns 3 L in the separate
   spillway cistern up to capacity. Y releases that reward over the shaft.
5. The rack starts with three trays. Between loads, add a fourth for $450
   and a fifth for $1,200. The rig rises with the grate. Each purchase places
   another physical tray below the outlet and keeps the current water.

Open `grand-motherload.html?cascade=1` for a disposable run on the grate with
water aboard, a mixed bin and enough cash to try both upgrades. Collecting
replenishes an empty sample bin in this preview. Loading and saving regular
valleys are disabled in that tab.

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
1,800 parcels per native second while the tank has water. The hopper drops
120 grains per native second in seven lanes. Gold, magnetite and quartz
use the demo's densities and contact rules. There is no prescribed speed
along a tray, timed recovery, or forced transit to the next tray.

Each 288-unit aluminum run has a grade of 0.128 and three raised 6 by 6
riffles. Five smaller rubber ribs, each 2 units wide and 3 high, sit
around each riffle. Water and grains collide with all six bars. The solver
reflects alternating beds and uses the same geometry as the drawing. The end frame contains splashes. Below the last opening,
the screen intercepts parcels. The pump credits the tank as each water
parcel reaches the screen. The tank and return pipe use volume accounting.
The game divides the 30 L charge into 18,000 parcels. Flow can surge or
pause if the tank empties before water returns. Closing the inlet leaves
liquid already on the rack free to drain or pool.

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
identity only. Packet motion determines recovery. Ordinary loads use one
inclusion per scoop. Above 360 scoops the solver can group identical
inclusions from the same material into a packet. The inventory tracks the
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

Saves hold the water charge, valve setting, tray count, pan, resolved misses and reserved
lots. Reload primes the loop from its saved charge and feeds unresolved
minerals back through the inlet. Particle coordinates are transient.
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
PAD_ONLY=1 node tools/sluice-paydirt-smoke.mjs
LAYOUT_ONLY=1 node tools/sluice-paydirt-smoke.mjs
node tools/sluice-orientation-smoke.mjs
```

Unit checks use explicit catch and miss fixtures. Browser checks use real
WebGPU particles in an isolated profile. They compare the configuration
with the demo, observe all trays and the return screen, verify conservation,
and exercise cleanout, saves, offscreen flow, mobile rotation and pause.
