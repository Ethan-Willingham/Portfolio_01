# Dirt, stone and the open-air sluice

The sluice is part of the valley as of v33.4.0. It runs in the same scene as
the rig, weather and ponds. Ore refinement stays disabled.

## Play

Sell $150 of ore at the store to unlock the grate and the earth bin. Older
valleys with the mill already open keep access. Fly left from the red store.
The small striped grate beside the high tank is a one-way landing. Fly up
through it and descend onto it. Down drops through. Wide zoom frames the rack
on landing. Close zoom remains available for following individual grains.

1. Fit the $65 Scoop in the Workshop. Press F or tap Scoop to switch tools,
   then drive over a pond to collect water. Land and press P, tap Fill tank
   or click the left stick. Partial fills count. Only water transfers, up to
   30 L. The pump starts at full charge and runs even with an empty bin.
2. Drill or blast dirt and stone. The bin holds 36, 54, 80, 112, 164, 240 or
   360 scoops by cargo level. A full bin leaves extra earth behind. Ore has its
   own slots. The fuel pad leaves the bin alone. The store pays $2 per raw scoop.
3. Land again and press P or tap Dump. The whole bin and any stock left at
   the sluice enter one pass. Take off at any time. Each slot that catches
   concentrate adds to the pan. The last mineral packet to reach a slot or
   the sump finishes the pass. Loose sand may still be in motion.
4. Use Finds to inspect the catch. Collect on the grate with the same input.
   The pan pays once. Missed pieces return to storage for the next pass with
   their identities intact. Each catch still earns 3 L in the separate
   spillway cistern up to its capacity. Y releases that reward over the shaft.
5. The rack starts with three trays. Between loads, add a fourth for $450
   and a fifth for $1,200. The rig rises with the grate. Each purchase places
   another physical tray below the outlet and keeps the current water.

Open `grand-motherload.html?cascade=1` for a disposable run on the grate with
water aboard, a mixed bin and enough cash to try both upgrades. Collecting
replenishes an empty sample bin in this preview. Loading and saving regular
valleys are disabled in that tab.

## Physics and rendering

`171-wash-flow.js` uses a local 2D particle model at 120 Hz. It adapts the
sand dam's discrete contact model and the gold sluice's material slip in
[Water, Smoke and Slime](../WATER_MACHINES.md) to a small CPU domain. The
main lake solver and its WebGPU budget are unchanged.

All particles share gravity. A linked grid finds pairs within seven world
pixels. Overlap and relative velocity drive normal impulses. Grain friction
is bounded by the normal impulse. Water and grain velocities exchange
momentum through an implicit drag step. The reference density ratios are 1
for water, 2.65 for sediment, 5.2 for mineral grains and 19.3 for gold.
The 0.128 grade, three raised riffles per run, 13-pixel catch strips behind
the crests and the open drops use the same geometry for contact and drawing.
A mineral packet touching a catch strip enters the pan. A packet clearing
the final end falls to the tailings strainer. The catch strips model a
selective mat. Recovery is a game result, with no real-world calibration.

The input valve draws from a finite head. Each of the 1,500 water parcels
is in the tank, moving freely, or being pumped up the return line. The
quantity stays at 30 L. The return pipe uses a constant pump speed. The
rack runs while out of sight. Pausing, inactivity, portrait mode and scenes
that suspend the valley stop its clock. There is no offline progress.

`172-sluice.js` places the grate and preserves the old hatch and spillway.
`173-sluice-machine.js` caches the timber and steel, then reconstructs the
liquid surface from the live density field. `174-sluice-station.js` handles
landing actions and the in-world controls. Flight collision and framing are
in 070 and 080. Short landscape screens share the instrument rail.

## Material identity and saves

`171-pay-dirt.js` defines the 18 materials, their prices and weights. Each
scoop contributes one mineral inclusion. The seeded sequence fixes the
identity only. Packet motion determines recovery. Ordinary loads use one
inclusion per scoop. Above 100 scoops the solver can group identical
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

Saves hold the water charge, tray count, pan, resolved misses and reserved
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
node tools/sluice-paydirt-smoke.mjs
PAD_ONLY=1 node tools/sluice-paydirt-smoke.mjs
LAYOUT_ONLY=1 node tools/sluice-paydirt-smoke.mjs
node tools/sluice-orientation-smoke.mjs
```

The model checks compare wet and dry grains, both momentum components, the
water balance and the same eight seconds at 15, 24, 30 and 60 frames per
second. The browser checks use an isolated profile and test-only fixtures.
