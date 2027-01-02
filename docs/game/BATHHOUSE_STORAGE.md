# Bathhouse liquid storage

Three riveted 320 L silos sit beside the bathhouse. Each holds one liquid
identity. Empty silos can accept a different liquid. A sight glass shows the
actual fill fraction and the outlet wheel marks the selected liquid.

Water, brine and legacy oil can enter the silos. Snow stays in the Scoop.
Nectar and Lumen stay in the rig during an unload. Use the hose directly
or pour into an excavated, iron-lined basin in the mine. Stock from old
tanks remains available through **Take** or the hose. A blocked hose
leaves unspent rare liquid in the rig. The one-way recovery queue stores
only existing supplies and their original heat.

`074-bath-silos.js` owns the storage state and transfer functions. Counts use the
same particles as the world solver and rig tank, with 100 particles per displayed
litre. The first tank starts with a 95 L supply of water when the baths are enabled.

- `bathSiloDepositRig()` explicitly unloads carried liquids into matching tanks,
  then empty tanks. Excess and incompatible liquids stay aboard.
- `bathSiloDeposit(index, type, count)` fills one compatible vessel from the rig.
  `bathSiloWithdraw(index, count)` returns liquid within the rig's shared capacity,
  including space already occupied by snow.
- `bathSiloSelect(index)` selects that vessel's identity.
  `bathSiloSelectLiquid(type)` selects an identity directly.
- `bathLiquidCount(type)` includes silo stock, carried stock, recovered legacy
  supplies, and reserved pours. It never includes another material.
- `bathSiloEmit(type, count, x, y, vx, vy)` reserves stock and uses the existing
  liquid emitter. Only accepted particles leave inventory. A blocked nozzle or full
  solver keeps ordinary stock in its typed queue. Rare stock stays at its source.

The hose must use `bathSiloEmit` for each actual discharge and must not also
subtract from `bathPour` or call `bathTakeWater`. Selection changes do not relabel
pending liquid. This lets water and mineral streams share the same tools without
turning all stored quantities into water.

`bathSiloSave()` records assigned identities, counts, temperature, selection,
and pending quantities. Call `bathSiloRestore(saved.silos, saved.pour)` after the
service restore has loaded `bathSupplies`; then clear the old `bathPour` field.
Separately reserved old queued water migrates even when typed silo queues are
also present; clearing `bathPour` after restore prevents a duplicate on the next
save. Recovered garden supplies fill compatible silos,
while overflow remains in its existing supply bin. Oversized or retired saved
vessels retain excess liquid in a pending queue instead of discarding it.
`bathSiloReset()` clears storage for a new game.

Stored liquid defaults to 20 C. Same-material transfers preserve the mass
weighted temperature. After successful emission,
`bathThermalOnPour(type, count, temperatureC, x, y)` gives the thermal model the
actual output. Optional `bathThermalRigTemperature` and `bathThermalRigReceive`
hooks allow a future rig temperature model without changing storage accounting.

`drawBathSilo(context, index, x, y, width, height, options)` and
`drawBathSilos(context, x, y, width, height, options)` use the existing building
palette, catalogue liquid colors, and caller-provided coordinates. They return
hit rectangles, leaving camera placement and input routing to the scene. Set
`labels: false` for tiny exterior art; room controls supply readable liquid names
and quantities. Representative silo art should draw during shader warm-up.

Verify the storage contract with `node tools/test-bath-silos.cjs`. It covers
rejected rare deposits, one-way recovery, mixed transfers, full containers, snow separation, blocked and partial
emission, selection changes, thermal accounting, save reload, old supplies,
overflow retention, and drawing coordinates.

Exterior siting starts one tile beyond the tower's right eave and scans for a dry
208-pixel footprint. It excludes pond banks, the station/depot footprint, and the
world edge. The saved site stays fixed. `bathSilosExteriorRect()` and
`isPointOnBathSilos(x, y)` use the same bounds. `drawBathSilosExterior()` draws the
three vessels, stone plinth, and copper manifold, and calls
`bathSilosLayFoundation()` once to protect only the footprint's surface cells.
Deeper terrain remains mineable. As with the existing bath foundation, an old
save with the rig in a newly reinforced cell returns the rig to its top.

Developer mode can discharge the selected liquid through `bathSiloEmit` without
consuming or replenishing persistent inventory. The same emitter still enforces
blocked nozzles and solver capacity. Gameplay availability controls should allow
this mode explicitly, rather than adding fictional stock to silo save data.
