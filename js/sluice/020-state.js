  /* ---- Game State ---- */
  var world = [];
  // V8 keeps a field that has only ever held whole numbers as a whole number,
  // and compiles against that. Its first decimal changes the object's layout,
  // which throws away every compiled function that reads it, and slow versions
  // run until new ones are ready. About sixty fields did that in the first
  // seconds of play. So let each hold a decimal once, before play begins. The
  // same goes for lists of numbers.
  function steadyNumbers(o) {
    for (var k in o) {
      var v = o[k];
      if (typeof v === 'number') { o[k] = 0.5; o[k] = v; }
      else if (Array.isArray(v) && typeof v[0] === 'number') { var first = v[0]; v[0] = 0.5; v[0] = first; }
    }
    return o;
  }
  function steadyWorld() {
    rainDryWorld = null; // tiles laid while loading do not report themselves
    [cam, player, player.fx, rain, rain.plow, rain.climate, rain.field, snow, snow.field, snowAir, surfaceWind, weather,
      p4Fan, siphon, drillAnim, SUN].concat(surfacePonds, jelloBodies, skySlimes).forEach(function (o) { if (o) steadyNumbers(o); });
  }
  // Soft bodies come from an engine shared with the toy page, so new ones are
  // steadied here, once each, as they turn up.
  var steadyBodies = typeof WeakSet === 'function' ? new WeakSet() : null;
  function steadyNewBodies() {
    if (steadyBodies) for (var i = 0; i < jelloBodies.length; i++) if (!steadyBodies.has(jelloBodies[i])) {
      steadyBodies.add(jelloBodies[i]); steadyNumbers(jelloBodies[i]);
    }
  }
  var cam = { x: 0.5, y: 0.5 };
  var player = {};
  var TERRAIN_CHUNK_TILES = 4;
  var TERRAIN_CHUNK_PX = TERRAIN_CHUNK_TILES * TILE;
  var TERRAIN_CHUNK_PAD = 10;
  // TERRAIN_CHUNK_RENDER_SCALE_MIN/MAX and the live TERRAIN_CHUNK_RENDER_SCALE
  // live in the Resolution config block (v13.21 — all res knobs in one place).
  var TERRAIN_CHUNK_CACHE_LIMIT = 180;
  var TERRAIN_CHUNK_REBUILDS_PER_FRAME = 1;

  // ============================================================
  // TILE DETAIL ATLAS
  // Pre-renders the expensive per-tile clod/chip detail into 16
  // variants per (kind, layer). Chunk rendering then becomes a
  // drawImage from the atlas instead of ~150 hash calls + ellipses
  // per tile. Set USE_TILE_ATLAS = false to revert to live rendering.
  // The variant for each (r,c) is picked by tileHash01 so the same
  // world tile always gets the same detail across chunk rebuilds.
  // ============================================================
  var USE_TILE_ATLAS = false;
  var TILE_ATLAS_VARIANTS = 16;
  var TILE_ATLAS_SCALE = 2;
  var TILE_ATLAS_BLEED = 4;
  var tileAtlasCache = null;
  var TILE_ATLAS_LAYERS = ['topsoil', 'bedrock', 'permafrost', 'fossil', 'deepcrust', 'magma', 'crystal', 'mantle'];
  var USE_EARLY_ORE_ATLAS = true;
  var EARLY_ORE_ATLAS_VARIANTS = 96;
  var EARLY_ORE_ATLAS_SCALE = 2;
  var EARLY_ORE_ATLAS_TYPES = ['coal', 'copper', 'bauxite', 'iron'];
  var earlyOreAtlasCache = null;
  var terrainChunkCache = {};
  var terrainChunkCount = 0;
  var terrainChunkUseTick = 0;
  var terrainChunkRebuildsThisFrame = 0;
  var terrainChunkPendingThisFrame = 0;
  var terrainVisibleThisFrame = 0;
  var terrainWarmupFrames = 3;
  var terrainChunkRebuildBoostFrames = 0;
  var introPhase = 'warmup';
  var introHoldTimer = 0.2;
  // Loading waits for settled assets, visible terrain, and cloud caches.
  // Gameplay remains frozen until the complete destination has faded in.
  var introSettledFrames = 0;
  var introWarmupFramesRun = 0;
  var terrainClearedKinds = {};
  var upgrades = {
    drillLevel: 1,
    fuelLevel: 1,
    hullLevel: 1,
    cargoLevel: 1,
    boosterLevel: 1, // booster: 5 thrust tiers, tier 3 = today's flight feel (getBoosterThrustMult)
    diveLevel: 0,    // Reverse thrust needs its own kit.
    scoopLevel: 0,   // The intake shares the drill mount, not its upgrade tiers.
    heatLevel: 0,    // 0 = no heated drill, 1 = owns it (binary upgrade)
    shieldLevel: 0,  // 0 = no heat shield, 1+ = tiers reduce magma damage
    vertLevel: 0,    // 0 = no upward drill, 1 = owns it (binary upgrade)
    pumpLevel: 0,    // 0 = no oil pump, 1+ = suction range + tank capacity
  };
  var shop = {
    drill:  [0, 85, 275, 725, 2400, 6000, 15000],
    // Fuel: 6 capacity tiers, like the other numeric upgrades. Front-loaded
    // curve (v11.35) so the first upgrade is meaningful and players aren't
    // stuck topping off a tiny tank all run.
    fuel:   [0,  50, 160, 420, 1100, 2800],
    hull:   [0, 150, 340, 700, 1600, 2800, 5200],
    cargo:  [0, 95, 290, 740, 1850, 4300, 8200],
    // Booster: 5 thrust tiers (tier 3 = today's feel). Length 5 => max level 5;
    // costs[lvl] = cost from lvl->lvl+1. Fresh runs start at tier 1 (see init()).
    booster:[0, 145, 475, 1400, 4200],
    dive:   [300],          // single purchase: downward thrusters
    scoop:  [65],
    heat:   [900],          // single purchase: heated drill
    shield: [2400, 5400],   // shield tier 1 (reduce magma dmg), tier 2 (immune)
    vert:   [1500],         // single purchase: drill upward
    pump:   [1600, 5200, 14000], // oil pump tiers: enables suction, bigger range/tank
    // A first warm soak covers a one-way trip, or a reserve and change.
    teleporter: 75,         // consumable — one-time-use return-to-surface charge
    balloon: 60,            // consumable — one-time-use rover-balloon deep drop
    bombSmall: 55,          // consumable — single-tile blast, breaks barrier
    bombLarge: 300,         // consumable — 3×3 blast, breaks barrier + clears terrain
    reserveFuel: 45,        // consumable — emergency fuel tank, auto-deploys at empty (max 4)
  };
  function drillArtTier(level) {
    return Math.max(1, Math.min(7, level | 0));
  }
  var money = 0;
  var cargo = [];
  var maxCargo = 5;
  var maxFuel = 30;
  var teleporters = 0;        // one-time-use teleport-to-surface charges
  var teleportFx = null;      // visual flash when a teleport fires
  var balloons = 0;           // one-time-use rover-balloon drop charges
  var bombsSmall = 0;         // small explosive charges (single-tile blast)
  var bombsLarge = 0;         // large explosive charges (3×3 blast)
  var reserveFuel = 0;        // emergency fuel tanks — auto-deploy when the main tank runs dry
  var RESERVE_FUEL_MAX = 4;       // most reserve tanks the rig can carry at once
  var RESERVE_FUEL_REFILL = 50;   // fuel granted when one reserve tank auto-deploys
  var explosions = [];        // active blast visual+damage effects
  var liveBombs = [];         // bombs that have been dropped and are currently fuse-burning
  var liquidParticles = [];   // compatibility view; liquid hot path uses typed arrays below
  var liquidCount = 0;
  // v14.2 — monotonic counter, bumped whenever the CPU side adds or removes
  // a particle (or oil suction nudges one). The WebGPU solver reads it to
  // decide when to re-seed its GPU buffers from these arrays: on frames
  // where it has not changed, the GPU keeps simulating its own resident
  // buffers, so the sim advances one step every frame regardless of how
  // long the async readback round-trip takes. See runFrame in liquid-wgpu.js.
  var liquidMutationSeq = 0;
  // v25.12 — WebGPU water draw idle countdown. draw() (runRender) always runs a
  // full-screen composite pass regardless of particle count, so on a dry surface
  // it burns GPU for nothing (a big slice of a weak mobile Mali's frame). drawLiquids
  // skips draw() once there is no water, but keeps drawing for this many frames AFTER
  // liquidCount hits 0 before idling: runRender uses the GPU-resident uploadedCount,
  // which lags the CPU liquidCount by the readback round-trip, so we let those tail
  // frames flush the GPU to empty (the composite pass loadOp:'clear' then wipes the
  // canvas to transparent — no ghost water) before stopping the draw entirely.
  var liquidWGPUIdleDrawFrames = 0;
  // v24.109 — GPU-resident mutation ops. Every particle add/remove (and the
  // few CPU-side state writes: the oil-suction nudge, the dig wake) is
  // logged here and REPLAYED on the GPU against its resident buffers,
  // instead of re-uploading the whole readback-lagged CPU mirror over live
  // water (which snapped every particle backwards in time on each mutation).
  // CONTRACT: any code that bumps liquidMutationSeq MUST also push a
  // matching op (or set liquidOpsOverflow), or its change never reaches the
  // GPU while the GPU is resident. Slot layouts (flat number array):
  //   ADD    1, x, y, vx, vy, type, origin
  //   REMOVE 2, i
  //   POKE   3, i, vx, vy, aeration, type, origin   (suction nudge + wake)
  //   WAKE   4, i, type, origin                     (clear sleeping state)
  // Consumed (length = 0) by liquid-wgpu's applyParticleOps; the CPU solver
  // path and init() clear it instead. Overflow forces one full GPU
  // re-upload (the old behaviour) and the log restarts clean.
  var liquidOps = [];
  var liquidOpsOverflow = false;
  var LIQUID_OPS_MAX = 300000;
  // ?pondtest=1 dev hook (040): also enables the POND stat probe (070) so
  // headless runs can chart sleep convergence without the dev overlay.
  var pondTestMode = false;
  // v24.143 — which pondtest scenario: 1 shore spawn, 2 float mid-pond,
  // 3 = shore spawn + timed BREACH (070 digs the pond's right wall open
  // into a fresh pit at t=20s, so the dig -> drain -> flow -> re-settle
  // gameplay loop can be measured headlessly; the rest poses never
  // exercised it and that is exactly where the owner's slush / mid-flow
  // freeze / pressure-pop complaints live).
  var pondTestKind = 0;
  var pondTestBreachT = 0;          // seconds until/past the timed breach
  var pondTestBreachPond = null;    // the breached pond (probe pit/pond split)
  // v24.125 — pending ?wdbg=NAME:V,NAME:V lever sets (parsed in 040 init,
  // applied via gm.set on the first liquid update once the facade is up).
  // Lets headless harness runs set water levers with no keyboard, e.g.
  // ?pondtest=1&wdbg=DBG_DRAW:1,DBG_NO_SLEEP:1
  var pondTestWdbg = '';
  var pondTestProbeTick = 0;
  var liquidType = new Uint8Array(LIQUID_MAX_PARTICLES);       // 0 water, 1 oil, 2-4 minerals, 5 dry snow
  var liquidX = new Float32Array(LIQUID_MAX_PARTICLES);
  var liquidY = new Float32Array(LIQUID_MAX_PARTICLES);
  var liquidVX = new Float32Array(LIQUID_MAX_PARTICLES);
  var liquidVY = new Float32Array(LIQUID_MAX_PARTICLES);
  var liquidG00 = new Float32Array(LIQUID_MAX_PARTICLES);
  var liquidG01 = new Float32Array(LIQUID_MAX_PARTICLES);
  var liquidG10 = new Float32Array(LIQUID_MAX_PARTICLES);
  var liquidG11 = new Float32Array(LIQUID_MAX_PARTICLES);
  var liquidDensity = new Float32Array(LIQUID_MAX_PARTICLES);
  var liquidAeration = new Float32Array(LIQUID_MAX_PARTICLES);
  var liquidOrigin = new Uint8Array(LIQUID_MAX_PARTICLES);  // 0 world, 1 surface water, 2 surface oil
  var liquidPrevX = new Float32Array(LIQUID_MAX_PARTICLES);
  var liquidPrevY = new Float32Array(LIQUID_MAX_PARTICLES);
  var liquidLX = new Float32Array(LIQUID_MAX_PARTICLES);
  var liquidLY = new Float32Array(LIQUID_MAX_PARTICLES);
  var liquidPVX = new Float32Array(LIQUID_MAX_PARTICLES);
  var liquidPVY = new Float32Array(LIQUID_MAX_PARTICLES);
  var liquidGX = new Int32Array(LIQUID_MAX_PARTICLES);
  var liquidGY = new Int32Array(LIQUID_MAX_PARTICLES);
  var liquidDX = new Float32Array(LIQUID_MAX_PARTICLES);
  var liquidDY = new Float32Array(LIQUID_MAX_PARTICLES);
  var liquidW = new Float32Array(LIQUID_MAX_PARTICLES * 9);
  var liquidNbrs = new Int32Array(LIQUID_MAX_PARTICLES * 9);
  var LIQUID_STENCIL_OX = [-1, 0, 1, -1, 0, 1, -1, 0, 1];
  var LIQUID_STENCIL_OY = [-1, -1, -1, 0, 0, 0, 1, 1, 1];
  // Open-addressed hash table for cell lookup (replaces Map).
  // Power-of-two size keeps slot mod cheap. Frame-stamp trick lets us
  // "clear" by bumping a counter — only O(1) per frame regardless of fill.
  var LIQUID_HASH_SIZE = 1 << LIQUID_HASH_BITS;
  var LIQUID_HASH_MASK = LIQUID_HASH_SIZE - 1;
  var liquidHashKeys = new Int32Array(LIQUID_HASH_SIZE);
  var liquidHashVals = new Int32Array(LIQUID_HASH_SIZE);
  var liquidHashStamp = new Int32Array(LIQUID_HASH_SIZE);
  var liquidHashFrame = 0;
  // Sleep + freeze flags. Sleeping = locally still, skips ApplyGridPressure
  // + G2P. Frozen = far outside camera, skips everything.
  var liquidSleeping = new Uint8Array(LIQUID_MAX_PARTICLES);
  var liquidFrozen = new Uint8Array(LIQUID_MAX_PARTICLES);
  var liquidRestFrames = new Uint16Array(LIQUID_MAX_PARTICLES);
  // v26.65: orphan EVAPORATION (v24.158/175, the old dwell array and its
  // gm lever) is REMOVED entirely; owner rule: water is CONSERVED, no
  // particle ever disappears. The per-cell calm field (v26.63) brakes a
  // wedged stray by its own cell's stillness, so lone beads rest, sleep,
  // and persist; the orphan pass only WAKES unsupported sleepers now
  // (the hang test in 070).
  var LIQUID_SLEEP_FRAMES = 45;       // consecutive low-KE frames before sleeping (v24.112: 60 -> 45; edit2 liquid-wgpu.js)
  var LIQUID_SLEEP_VSQ = 9.0;         // px/s squared — sleep below this (v24.112: 1.0 -> 9.0, |v| < 3 px/s;
                                      // at 1.0 a settled pond's surface simmer kept every particle awake
                                      // forever. edit2 liquid-wgpu.js)
  var LIQUID_WAKE_CELL_VSQ = 0.007;   // cell-units squared — wake if local cell exceeds
                                      // (v24.112: 0.0005 -> 0.002 ~27 px/s; v24.125: -> 0.007 ~53 px/s.
                                      // Measured: an energized pond's ambient ripple peaks 40-90 px/s,
                                      // so at 27 the soup re-woke sleepers forever and never converged;
                                      // at 53 sleep ratchets up. Real disturbances (swim eject, digs,
                                      // bombs, fills) are 100s of px/s or explicit wake ops. edit2
                                      // liquid-wgpu.js)
  // v24.112 rest brake: extra per-substep damping ONLY below |v| = 25 px/s,
  // so the solver's standing pressure-noise floor (measured mean ~20 px/s in
  // a "settled" pond) decays to true rest and the sleep gate can latch.
  // Real flows above the threshold are untouched. edit2 liquid-wgpu.js.
  var LIQUID_REST_BRAKE_VSQ = 625.0;  // px/s squared — gentle stage below |v| = 25 px/s
  var LIQUID_REST_BRAKE = 0.92;       // gentle multiplier per substep
  var LIQUID_REST_BRAKE_HARD_VSQ = 100.0;  // px/s squared — hard stage below |v| = 10 px/s
  var LIQUID_REST_BRAKE_HARD = 0.75;  // hard multiplier per substep (beats the ~1 px/s pressure pump)
  // ---- v24.145 WATER STATE MACHINE: stimulated -> settling -> frozen ----
  // The v24.112-125 rest machinery (brake + viscosity 0.45 + per-particle
  // sleep) was tuned to make a LEVEL RESTING pond converge, but it ran
  // unconditionally, which produced exactly the owner's three complaints:
  //   - SLUSH: the brake grinds ALL motion under 25 px/s + visc 0.45 all
  //     the time, so flowing water moves like cold honey;
  //   - MID-FLOW FREEZE: the brake drags gentle flows under the 3 px/s
  //     sleep gate, freezing water in an UNLEVEL pose with stored head;
  //   - PRESSURE-POP WAVES: sleeping particles splat mass but skip the
  //     pressure solve, so they are walls; awake water piles against them
  //     until a cell bursts the 53 px/s wake threshold and a whole patch
  //     wakes in sync (per-CELL wake) = pop, wave, re-sleep, forever. The
  //     ~200ms idle-skip heartbeat (merged catch-up step) re-kicked full-
  //     sleep ponds the same way.
  // The cure is the rigid-body engine pattern (island sleep): the water
  // body is either LIVELY (calm 0: no brake, low viscosity — splashes and
  // flows like water), SETTLING (calm ramps to 1: the proven brake+visc
  // grind it to stillness), or FROZEN (stepping stops ENTIRELY — time does
  // not pass for the water, so it physically cannot pop; no heartbeat, no
  // banked catch-up dt). Only a real stimulus thaws it: dig-wake/suction
  // ops, rig above the speed gate, explosions, rocket. Fills/drains/sweeps
  // (ADD/REMOVE ops) are SOFT stimuli: they thaw + hold the settle timer
  // but do not drop calm, so a streamed pond arrives serene, not sloshing.
  // Driven per frame by liquidStateTick (070); calm rides to the GPU in
  // SimParams g2pB.w (the old _pad lane) and scales the brake factor
  // toward 1; grid viscosity is host-blended into the same uniform lane
  // the lever already used. edit2 liquid-wgpu.js (kernel + reference).
  var LIQUID_FREEZE = 1;              // 1 = whole-body freeze enabled (0 = legacy idle-skip path)
  // v24.169 — SAHARAN-RAW master switch (the re-port experiment). 1 = run
  // the sim like saharan's demo: ZERO dissipation (damping 1.0, motion 1.0,
  // grid-visc 0), NO sleep, NO brake, NO freeze, calm pinned 0. The bet:
  // our limit-cycle popcorn is the calm-machinery (esp. velocity damping
  // applied to v but NOT its affine matrix, so the affine re-injects what
  // damping removes); saharan damps NOTHING and is calm, so removing it
  // should kill the injection rather than unleash it. A/B via gm water.RAW
  // / ?wdbg=RAW:1 (it IS the default now; 0 restores the old machinery).
  // v24.169 — DEFAULT ON. The re-port: run saharan's model (zero dissipation,
  // no sleep/brake/freeze/visc). Measured vs the old machinery: the violent
  // synchronized pops ("pulled to the middle, BOOM, wave") are GONE; what
  // remains is a faint uniform shimmer (mean ~10 px/s), bounded, no explosion
  // even under sustained stimulus — saharan's actual rest behaviour, mostly
  // hidden under the surface render. water.RAW = 0 restores the old machinery.
  // v25.32 — DEFAULT OFF (the owner's shallow-popcorn call, 2026-07-03): the
  // raw shimmer is NOT hidden on 1-2 tile water — a shallow pool is all
  // surface, so the permanent limit-cycle simmer + its periodic 30-100 px/s
  // bursts read as endless popcorn/boil ("when only 1 tile deep of water
  // exists, it should be calm"). The state machine below (lively -> settling
  // -> frozen) is exactly that contract, and the reasons RAW benched it are
  // obsolete: the pops' true root was the gravity/cadence mismatch (fixed
  // v24.169 SUBSTEP_DT+GRAVITY, kept), the runaway is fixed at the source
  // (v24.182-186 DENS_CAP + DECLUMP, kept), and MAX_VEL/BURST_DAMP still
  // bound bursts. Lively water keeps near-raw feel (DAMP_LIVE/MOTION_LIVE/
  // VISC_LIVE floors); calm water now actually goes still and freezes
  // (stepping stops = zero cost at rest). A/B: gm water.RAW / ?wdbg=RAW:1.
  var LIQUID_RAW = 0;
  // v24.170 — RAW UNIFORM DAMPING. Back to 1.0 (= pure saharan, no uniform
  // damp) in v24.173: a uniform per-substep damp settles bursts too weakly
  // AND, with the clamped EOS, creeps the rest baseline up (damp -> particles
  // sink/compress more -> clamp converts it to pressure energy). The settling
  // is now done by the SPEED-GATED burst damp + velocity clamp below, which
  // leave resting water (already mean ~3-4 px/s from the v24.169 fix) alone.
  // Kept as a lever (0.97-1.0) for A/B; default 1.0 = untouched rest.
  var LIQUID_RAW_DAMP = 1.0;
  // v24.183 — RAW grid viscosity (the EOS-limit-cycle killer in RAW mode). 0 =
  // pure saharan (no viscosity, the v24.169 default). Raise it (e.g. 0.1-0.3)
  // to settle a stressed field that the velocity damping can't (the runaway
  // re-saturates the speed cap each step; grid viscosity cancels it at the
  // source). Live via gm water.RAW_VISC; pushed to GRID_VISC each frame by the
  // RAW branch in liquidStateTick (070).
  var LIQUID_RAW_VISC = 0;
  // v24.173 — THE OLD-FAITHFUL FIX (two parts; root-caused with the owner).
  // Stirring/compressing water over-densifies pockets; the clamped pressure
  // model ejects those particles HARD, and with no dissipation (saharan-raw)
  // that energy never leaves — a few "huge crazy particles" appear, hand
  // energy to neighbours, and the EOS re-injects on the next compression =
  // the owner's "infinite explosion fest." Two missing safeguards fix it:
  //   1. MAX_VEL — a hard per-particle speed cap (CFL stability backstop this
  //      sim never had). No particle can go crazy-fast, so a stir can't blow
  //      up into a runaway; the total energy is bounded. High enough to allow
  //      a dramatic Old-Faithful spew, low enough to kill the 1000s-px/s rage.
  //   2. BURST DAMP — speed-gated velocity damping: bleed energy ONLY from
  //      fast (disturbed) water and leave slow/resting water untouched, so a
  //      disturbance spews then settles (Old Faithful) WITHOUT the rest creep
  //      a uniform damp causes. Ramps from GATE_LO (no damp, above the rested
  //      ambient peak) to GATE_HI (full BURST_DAMP). Applied to the CARRIED
  //      linear velocity only (move full, affine full) = the MLS-MPM-
  //      consistent "velocity damping" form, never the move/transfer scale
  //      (that pumps energy). Water only; oil already self-damps. Always-on
  //      (only touches fast water, so the locked resting-calm baseline is
  //      safe). edit2 liquid-wgpu.js (module consts + SimParams g2pC lane +
  //      WGSL g2p kernel + the bit-faithful fr() reference). gm water.MAX_VEL
  //      / water.BURST_DAMP / water.BURST_GATE_LO / water.BURST_GATE_HI.
  var LIQUID_MAX_VEL = 600.0;         // px/s — hard per-particle speed cap (0 = off)
  var LIQUID_BURST_DAMP = 0.985;      // per-substep factor for FULLY-fast water (1.0 = off)
  var LIQUID_BURST_GATE_LO = 100.0;   // px/s — burst damp starts here (above rested ambient)
  var LIQUID_BURST_GATE_HI = 300.0;   // px/s — burst damp reaches full BURST_DAMP here
  var LIQUID_VISC_LIVE = 0.02;        // v26.54: 0 -> 0.02: a small always-on base diffusion floor to
                                      // pair with the eddy exchange (probe-tuned with it; one fifth of
                                      // the 0.10 that read as honey in v25.44, and the honey era also
                                      // compounded DAMP/MOTION floors that stay retired). (History:
                                      // v24.150 0.15 -> 0.08, v24.152 0.05, v24.157 0.10, v25.44 0;
                                      // the settled grind still gets the full LIQUID_GRID_VISC lever
                                      // value as calm ramps.)
  // v26.53 — two-scale quiet filter. The grid blend removes microscopic
  // disagreement and now includes one-cell-thick sheets. The tail brake
  // removes shared momentum only after supported body water falls below its
  // smooth speed gate. High-speed impacts and density-separated spray remain
  // raw; no stage sleeps, freezes, slows the material clock, or changes size.
  var LIQUID_QUIET_VISC = 0.026;
  var LIQUID_QUIET_SPEED = 43;         // px/s: both quiet stages disengage here
  var LIQUID_QUIET_SHEAR = 11;         // px/s: grid blend disengages by this delta
  var LIQUID_QUIET_DRAG = 0.0032;      // per-substep supported-water tail brake
  // v26.54: eddy dissipation (the inverse of the quiet shear gate). The
  // quiet blend dies where neighbour disagreement exceeds its gate, which
  // left energetic disorder (boiling shallow films, standing swirl in big
  // bodies, a bore's leading edge) undamped forever in the 15-100 px/s
  // window between the quiet ceiling and the burst-damp floor. Each massy
  // cell pair now exchanges momentum scaled by the harmonic mass mean and
  // a smoothstep on that pair's own disagreement (momentum-conserving, so
  // a surge pays for every bit of crest it entrains), which means churn
  // bleeds fastest where it is most disordered while coherent translation
  // at any speed (free fall, pours, a dam-break front) exchanges nothing.
  // FLOOR_REACH extends floor friction's grip up to three cells above the
  // touching row at a height-decaying fraction, the real reason a puddle
  // stills in a second while a lake sloshes on; without it a shallow bore
  // skates over its own gripped bottom row. edit2 twins in
  // js/liquid-wgpu.js (module defaults stay 0 there; the game pushes
  // these live values after the boot self-tests).
  var LIQUID_TURB_VISC = 0.4;          // eddy exchange rate per substep
  var LIQUID_TURB_REF = 60;            // px/s pair disagreement at full gate
  var LIQUID_FLOOR_REACH = 1.0;        // graded bottom boundary layer strength
  // v26.55: EOS knee hinge width (density-ratio units; 0 = legacy hard
  // knee). Quadratically softens near-rest pressure kicks, cutting the
  // free-surface rectifier pump behind the shallow-band fizz. edit2 twin
  // in js/liquid-wgpu.js (module default 0; pushed after boot).
  var LIQUID_KNEE_W = 0.12;
  // v26.56: lively floors for the calm-ramp blends (pour-honey fix).
  // While water really flows (fastHold drains calm), the eddy exchange
  // relaxes to TURB_LIVE and the floor reach to REACH_LIVE, so a landing
  // stream keeps its churn and runout; at rest both return to the full
  // fizz-killing grip. Measured on the standalone pour probe: the full
  // static grip cut the landing disc's fast fraction 17.9 -> 2.5 percent
  // and halved the runout, which the owner called honey.
  var LIQUID_TURB_LIVE = 0.12;
  var LIQUID_REACH_LIVE = 0.45;
  // v26.64: reach cap for OPEN water (the confinement gate's slick
  // floor): bed cells that can reach open air, and their columns, take
  // at most this much bottom grip so unconfined sheets drain off a
  // ledge instead of parking. Confined pools never see the cap.
  var LIQUID_REACH_OPEN = 0.15;
  var LIQUID_REACH_VY = 1.0;        // vertical-reach strength floor, liveliness-independent
  var liquidFracEMA = 0;              // v26.63: low-passed fast fraction for the calm target
  // v26.62: calm is a CONTINUOUS controller now (liquidStateTick): the
  // target falls smoothly with the live fast fraction (fully lively at
  // 5 percent moving above 24 px/s, fully calm at none), rises with slew
  // 2 x CALM_RAMP and falls with ~0.45 s. The old binary gate landed the
  // whole rest grip at once and killed a long slosh in a blink. The
  // demo's waterLivelinessTick mirrors the same curve host-side.
  // v24.152 — THE SLOSH FIX: the reference demo (saharan, the codebase our
  // solver is ported from) runs essentially UNDAMPED; ours carried months
  // of anti-popcorn dissipation on EVERY substep at 240 Hz: DAMPING 0.992
  // (-> 14.6%/s of velocity kept) x MOTION_SCALE 0.97 (-> 0.07%/s) meant
  // free sloshing died in ~1-2 s ("it just dies pretty quickly after
  // applying stimulus"). Those protections matter for SETTLING, not for
  // play: blend both toward raw while LIVELY (calm 0), restore the full
  // levers as calm ramps to 1. Host-side blend, pushed per frame like the
  // grid viscosity — no kernel changes; boot self-tests see the pristine
  // levers (the first state tick runs after go-live).
  // v24.157 — LIVELY DISSIPATION FLOOR. v24.152's near-raw values
  // (0.9995 / 1.0 / visc 0.05) EXPLODED a freshly-streamed lake under
  // sustained stimulation (the owner flew in: rig stim pinned calm at 0,
  // and the clamped-EOS energy pump compounded unchecked — the old
  // damping stack was what bounded that pump; "the brake must stay" was
  // measured WITH damping on). The lively state must always dissipate
  // faster than the pump injects: these values lose roughly half as much
  // energy as the old always-on stack (still far sloshier than pre-152)
  // and hold a permanently-stimulated fresh fill bounded for minutes
  // (?pondtest=4 is the regression harness for exactly this).
  // v25.44 — THE HONEY FIX: the v24.157 floor is RETIRED (values -> pure
  // saharan-raw). The floor existed because the lively state had to
  // out-dissipate the clamped-EOS energy pump; the v25.42 SHOCK LIMITER
  // (LIQUID_PRESSURE_MAX_DV) now bounds that pump at the source, so the
  // floor only added drag. It was also compounding 1.55x harder per wall
  // second since the v25.29 timescale (per-substep factors at 186/s):
  // damp 0.9985 x motion 0.997 kept only ~43%/s of velocity — bomb slosh
  // died in ~1.5 s and every flow oozed like honey. Measured at raw
  // (motion-pixel decay, same pond, same bomb): 3.6-5x bigger splash,
  // living tail 6+ s, drain 324 vs 209 particles/s — while the pondtest=4
  // explosion regression stays bounded (mean 2.2-3.5, max 27) and rest
  // stays pop-free (fast avg 1.6). gm water.DAMP_LIVE / MOTION_LIVE /
  // VISC_LIVE restore any of it live; the settled (calm-ramped) targets
  // are untouched.
  var LIQUID_DAMP_LIVE = 1.0;         // per-substep damping while lively (1.0 = raw; was 0.9985, the floor)
  var LIQUID_MOTION_LIVE = 1.0;       // full APIC transfer while lively (was 0.997; lever 0.97 = settled target)
  var liquidDampEff = LIQUID_DAMPING;
  var liquidMotionEff = LIQUID_WATER_MOTION_SCALE;
  var LIQUID_CALM_RAMP = 1.2;         // s — calm 0 -> 1 ramp once quiet
  // v25.39 — REST LIVELINESS CAP (the owner: fully-settled water "looks
  // horrible... although for the .5 seconds that it is transitioning from
  // popcorny to still, it's right where I want it"). The calm ramp no
  // longer runs to 1.0 (full brake + full grid-visc + accumulating sleep =
  // rigid, dead water); it stops at LIQUID_CALM_MAX, so the PERMANENT rest
  // state is the mid-transition physics he pointed at: the popcorn is still
  // ground out by the half-strength brake, but the pond keeps a faint
  // living shimmer and particles mostly stay above the sleep gate. 1.0
  // restores the old dead-still settle; lower = livelier rest. The
  // whole-body freeze latch requires calm >= 1, so any cap < 1 also
  // structurally disables the freeze the owner vetoed ("we absolutely
  // cannot just freeze all the water"). gm water.CALM_MAX (live; a live
  // drop below the current calm clamps down next tick).
  // v25.41 — DEFAULT 0 (the owner's holistic call: "i dont think it should
  // ever freeze unless off screen"). The shallow popcorn is now fixed at
  // the physics root (LIQUID_COHESION + LIQUID_AIR_DRAG in 010): the EOS
  // can pull its surface back together, so the brake/settle machinery is
  // no longer needed to fake calm — water is pure fluid at all times on
  // screen (per-particle off-screen freezing is camera-distance-based and
  // untouched). The whole state machine stays one lever away: raise
  // water.CALM_MAX to re-engage settling (1 = the old full grind+freeze).
  // v26.55: 0 -> 0.45. Re-arms the v24.112 two-stage rest brake through the
  // state machine (stimulus still snaps calm to 0 = raw), parked safely
  // under the 0.5 sleep latch. Measured: the 5-25 cell shallow band hosts a
  // vertical pressure-gravity breathing orbit that no gated sink touches
  // (mean 8-10 px/s forever); the brake is the only lever that drains it
  // (to ~4 px/s with the knee hinge). The old settled-look side effects are
  // gone: the calm-blend targets (DAMPING / MOTION / GRID_VISC in 010) are
  // neutralized to their live values, so calm now means ONLY "brake the
  // sub-25 px/s tail", never thicker or slower water.
  var LIQUID_CALM_MAX = 0.45;
  var LIQUID_STIM_HOLD = 1.0;         // s — quiet time before calm starts rising
  var LIQUID_STIM_MAX = 6.0;          // s — hard cap: settle regardless of fast-water hold (convergence guarantee)
  var LIQUID_FAST_VSQ = 576.0;        // px/s squared — "still really flowing" metric (24 px/s, above the
                                      // brakeless ambient mean ~14, far below real flows at 50-300)
  var LIQUID_FREEZE_AWAKE_MIN = 6;    // freeze latch: awake count slack (absolute)
  var LIQUID_FREEZE_AWAKE_FRAC = 0.02; // freeze latch: awake fraction cap
  var LIQUID_FREEZE_HOLD = 0.5;       // s — latch condition must hold this long before freezing
  // v24.164 — FORCE FREEZE (the popcorn killer). A deep lake NEVER reaches
  // the awake-count freeze latch above, because the clamped-EOS limit cycle
  // (clump -> over-compress -> violent pressure release -> wave -> repeat,
  // the owner's "pulled to the middle then BOOM every ~0.5 s") keeps the
  // awake count high forever. Resting water shouldn't be simulated at all
  // (still water doesn't move), so after the body has been CALM (calm==1,
  // no stimulus) this long we freeze it REGARDLESS of awake count — but
  // only in a velocity TROUGH (!fastHold, few fast particles) so the
  // frozen snapshot is near-flat, not mid-wave. A jet/dig thaws it instantly.
  var LIQUID_FORCE_FREEZE_T = 1e9;    // v24.166 — DISABLED (was 2.0): the force-freeze froze mid-splash
                                      // particles in the AIR (owner: "frozen, way too big"). It only
                                      // masked the real bug anyway — our sim GAINED energy at rest. That
                                      // rest runaway is now fixed AT THE SOURCE (LIQUID_DENS_CAP + the
                                      // anti-clump pass, v24.182-186), so this masking force-freeze is no
                                      // longer needed for it. Set to a finite value to re-arm for A/B.
  var liquidCalmHoldT = 0;            // s calm has held at 1 (reset by any stimulus / calm drop)
  var LIQUID_CALM = 1;                // 0 lively .. 1 settled (state machine output, fround-quantized)
  var liquidGridViscEff = 0.45;       // host-blended viscosity = lerp(VISC_LIVE, LIQUID_GRID_VISC, calm)
  var liquidStimT = 99;               // s since last hard/soft stimulus
  var liquidStimSeq = -1;             // liquidMutationSeq tracker for stimulus detection
  var liquidFrozenAll = false;        // the whole-body freeze latch
  var liquidFreezeHoldT = 0;
  var liquidFastCount = 0;            // awake particles above LIQUID_FAST_VSQ (GPU: readback tally)
  var liquidPlayerFastFrames = 0;     // debounce: rig-above-gate must hold ~4 frames to count as
                                      // a stimulus (a single GC-hitch frame spikes |vy| via gravity*dt
                                      // and otherwise snaps a sleeping pond lively for nothing)
  var liquidStateName = 'live';       // probe/meter label: live | settling | settled | frozen
  // ---- Rig water forces ----
  // Density-weighted hull contact and local flow are sampled in 040.
  // Quadratic drag opposes motion RELATIVE to that flow. A heavy rig keeps
  // its entry momentum and sinks at roughly 430 px/s in a still lake;
  // there is no separate water speed cap. Falling streams supply drag
  // but no hydrostatic lift. Landing cushioning is handled separately.
  var WATER_RIG_DRAG = 1.4;          // /s drag rate at 400 px/s relative speed
  var WATER_RIG_BUOY = 0.14;         // gravity displaced by a fully submerged rig
  // v24.120 WATER DEBUG KIT — live A/B toggles for the resting-pond
  // "firecracker" hunt (whole sections jolt in sync ~1/s, then relax).
  // Each lever disables ONE suspect mechanism so the culprit can be
  // isolated by flipping it while staring at a pond (gm group 'water';
  // pair with DBG_DRAW's on-screen meter). All default 0 = shipping
  // behaviour. NO_SLEEP + NO_BRAKE also ride to the GPU kernels as a
  // bitmask in SimParams coll.w (edit2 liquid-wgpu.js: LIQUID_DBG_FLAGS
  // + WGSL G2P + the stage-5 reference); the rest are game-side only.
  var LIQUID_DBG_NO_SLEEP = 0;    // 1 = never sleep, force-wake sleepers (tests the sleep/wake limit cycle)
  var LIQUID_DBG_NO_BRAKE = 0;    // 1 = skip the two-stage rest brake (tests brake-threshold oscillation)
  var LIQUID_DBG_NO_IDLESKIP = 0; // 1 = never idle-skip sim frames (tests the merged heartbeat-step kick)
  var LIQUID_DBG_NO_SWEEP = 0;    // 1 = disable the ~2s stray sweep (tests sweep-removal jolts)
  var LIQUID_DBG_NO_PLAYER = 0;   // v24.167 DIAGNOSTIC: 1 = the rig is INVISIBLE to the water (no
                                  // eject, no cell-pin, not a stimulus). Isolates whether the resting
                                  // popcorn is the SIM injecting energy or the RIG COUPLING pumping it.
                                  // Game-side only (eject/pin live on the CPU mirror + GameParams).
  var LIQUID_DBG_FIXED_DT = 0;    // 1 = feed the sim a constant 1/60 s (tests frame-hitch/GC coupling)
  var LIQUID_DBG_DT_SPIKE = 0;    // ms — inject one fat frame every ~1.5 s (reproduces hitch coupling on demand)
  var LIQUID_DBG_DRAW = 0;        // 0 off | 1 meter + region box + pond extents | 2 = 1 + particle state dots
  var LIQUID_DBG_READBACK = 20;   // GPU mirror refresh cadence in frames (lower = snappier meter/dots while debugging)
  var LIQUID_ACTIVE_MARGIN = 0.85;    // v11.43 — wider margin so pools settle BEFORE the player arrives, instead of waking aggressively on approach (was 0.25)
  var liquidGridKeys = new Int32Array(LIQUID_MAX_CELLS);
  var liquidGridCount = 0;
  // v13.2 — particle-state census, refreshed each frame by
  // liquidUpdateActiveRegion; surfaced in the dev panel so liquid-sim
  // cost can be split across awake / sleeping / frozen particles.
  var liquidStatAwake = 0, liquidStatSleeping = 0, liquidStatFrozen = 0;
  var liquidCellGX = new Int32Array(LIQUID_MAX_CELLS);
  var liquidCellGY = new Int32Array(LIQUID_MAX_CELLS);
  var liquidCellMass = new Float32Array(LIQUID_MAX_CELLS);
  var liquidCellOilMass = new Float32Array(LIQUID_MAX_CELLS);
  var liquidCellAeration = new Float32Array(LIQUID_MAX_CELLS);
  var liquidCellVX = new Float32Array(LIQUID_MAX_CELLS);
  var liquidCellVY = new Float32Array(LIQUID_MAX_CELLS);
  var liquidCellDVX = new Float32Array(LIQUID_MAX_CELLS);
  var liquidCellDVY = new Float32Array(LIQUID_MAX_CELLS);
  var liquidGLCanvas = null;
  var liquidGL = null;
  var liquidGLProgram = null;
  var liquidGLBuffer = null;
  var liquidGLLocPos = -1;
  var liquidGLLocSize = -1;
  var liquidGLLocColor = -1;
  var liquidGLLocResolution = null;
  var liquidGLData = new Float32Array((LIQUID_MAX_PARTICLES + SNOW_FLAKE_CAP) * 7);
  var liquidGLDisabled = false;
  var liquidGLDrawCount = 0;
  // v14.30 — WebGPU engine switches. The game has two engines for smoke +
  // water: the WebGPU pair (js/liquid-wgpu.js + js/smoke-wgpu.js) and the
  // original WebGL-smoke + CPU-water path. WebGPU only works in a SECURE
  // context (HTTPS or localhost); on a plain-HTTP LAN address (e.g.
  // http://192.168.x.x) navigator.gpu is absent, so the modules fall back
  // to WebGL/CPU on their own no matter what these flags say.
  // WebGPU WATER is ON for an A/B against the CPU water under the v14.29
  // big-pond stress test; load with ?cpuwater=1 to force CPU water even on
  // HTTPS, so the comparison can be flipped on one device. Desktop smoke
  // runs on the same device since v29.11.0; ?gpusmoke=0 keeps it on WebGL.
  // Phones stay on WebGL smoke. Their shorter startup budget is spent on
  // water and fire.
  var USE_WEBGPU_LIQUID = true;   // WebGPU water — only takes effect in a secure context
  var USE_WEBGPU_SMOKE  = !/[?&]gpusmoke=0(?:&|$)/i.test((window.location && window.location.search) || '');
  var liquidWGPU = null;          // WebGPU liquid solver; created at boot when USE_WEBGPU_LIQUID (+ secure context)
  var smokeWGPU = null;           // both smoke fields on the liquid's device, created when USE_WEBGPU_SMOKE
  var USE_WEBGPU_JELLO = false;   // WebGPU jello inner loop — staged port (js/jello-wgpu.js), default OFF.
                                  // Stage 1 only boots the module + its self-test; nothing reads results yet.
  var jelloWGPU = null;           // Dormant GPU diagnostic; created for the GPU flag, dev mode, or ?jellogpucheck=1
  // Options handed to LiquidWGPU.create() — the persistent liquid typed
  // arrays (stable refs) + a live-count getter, so the GPU module can
  // mirror particle state without reaching into this IIFE.
  function liquidWGPUOpts() {
    return {
      // Stage 7 — the main game canvas. liquidWGPUCanvas is DOM-inserted
      // as its sibling (z-index 4) so the browser composites the liquid
      // layer natively, exactly like the CPU renderer's liquidGLCanvas.
      mainCanvas: canvas,
      warmSnow: true,
      onStartup: loadingWaterPrograms,
      // Water keeps real time at any frame rate. Phones share one step's
      // bookkeeping with the next five and tick the snow once a step instead
      // of three times. phoneEaseTick (350) sets the rest from how the phone
      // copes. None of it changes how fast anything moves.
      frameSteps: LIQUID_MAX_SUBSTEPS,
      leanSteps: isMobile ? 5 : 0,
      snowRate: isMobile ? 1 : 0,
      liquid: {
        getTerrainRenderMask: liquidTerrainRenderMask,
        getReflection: waterReflectionView,
        maxParticles: LIQUID_MAX_PARTICLES,
        getCount: function () { return liquidCount; },
        // v14.2 — GPU-residency signal; see liquidMutationSeq + runFrame.
        getMutationSeq: function () { return liquidMutationSeq; },
        peekOps: function () { return liquidOpsOverflow ? null : liquidOps; },
        // v24.109 — hand the pending mutation-op stream to the GPU replay
        // (Stage 8b in liquid-wgpu.js). Returns null exactly once after an
        // overflow, which tells the consumer to do a full re-upload; the
        // consumer resets the array's length when it has applied the ops.
        takeOps: function () {
          if (liquidOpsOverflow) {
            liquidOpsOverflow = false;
            liquidOps.length = 0;
            return null;
          }
          return liquidOps;
        },
        arrays: {
          type: liquidType, x: liquidX, y: liquidY, vx: liquidVX, vy: liquidVY,
          g00: liquidG00, g01: liquidG01, g10: liquidG10, g11: liquidG11,
          density: liquidDensity, aeration: liquidAeration,
          origin: liquidOrigin, sleeping: liquidSleeping,
          frozen: liquidFrozen, restFrames: liquidRestFrames
        },
        // World constants the Stage-5 G2P kernel needs for its world-bounds
        // position clamp (minX/maxX/minY/maxY in grid units).
        world: { COLS: COLS, TILE: TILE, TOTAL_ROWS: TOTAL_ROWS },
        // Stage 7 — live camera + canvas state for the WebGPU renderer.
        // The screen transform mirrors drawLiquidsWebGL: a particle at
        // worldX maps to device px (worldX - cam.x) * dpr * worldScale,
        // and liquidWGPUCanvas is sized to canvas.width/height like
        // liquidGLCanvas. Stage 8 wires this into the per-frame draw; the
        // Stage-7 self-test reads it once so the seeded particles render
        // at the correct on-screen location (the surface ponds).
        getSnowAir: function () { return worldSnowEnabled && !bathMode ? snowAir : null; },
        getView: function () {
          // v14.31 — active-region box (world px) for the WebGPU sim. It is
          // the same camera + LIQUID_ACTIVE_MARGIN box liquidUpdateActiveRegion
          // uses on the CPU path; the module culls its sim grid + kernels to
          // it so off-screen settled water no longer bloats the cell budget.
          var sw = viewW / worldScale, sh = viewH / worldScale;
          var mx = sw * LIQUID_ACTIVE_MARGIN, my = sh * LIQUID_ACTIVE_MARGIN;
          var rx0 = cam.x - mx, ry0 = cam.y - my;
          var rx1 = cam.x + sw + mx, ry1 = cam.y + sh + my;
          // v24.115 — never CUT a filled surface pond. Zoomed in, the camera
          // region (~38 tiles) is narrower than a wide pond (27-54 tiles), so
          // both region edges sat INSIDE the water; beyond them particles do
          // not even splat mass, so the live water saw vacuum at both cut
          // lines and currents + waves poured in from both sides forever
          // ("pop rocks"). If a filled pond overlaps the box, extend the box
          // to the whole pond (plus wall/splash margin). A pond ENTIRELY
          // outside stays fully static (uniformly skipped = perfectly calm).
          if (typeof surfacePonds !== 'undefined' && surfacePonds) {
            var pTop = (SKY_ROWS - 3) * TILE;
            for (var pi = 0; pi < surfacePonds.length; pi++) {
              var pd = surfacePonds[pi];
              if (!pd.filled) continue;
              // v24.148 — depth-aware bottom (deep lakes; old saves d=1):
              // a vertical cut inside the body is the same vacuum bug.
              var pBot = (SKY_ROWS + (pd.d || 1) + 2) * TILE;
              var pl = (pd.cL - 2) * TILE, pr = (pd.cR + 3) * TILE;
              if (pr <= rx0 || pl >= rx1) continue;          // no X overlap
              if (pBot <= ry0 || pTop >= ry1) continue;      // no Y overlap
              if (pl < rx0) rx0 = pl;
              if (pr > rx1) rx1 = pr;
              if (pTop < ry0) ry0 = pTop;
              if (pBot > ry1) ry1 = pBot;
            }
          }
          return {
            camX: cam.x, camY: cam.y,
            snowLight: scatDayWeight(computeSunElevation(timeOfDay)),
            workLamp: !bathMode && !gameOver && !gameWon && !deathSceneCapture ? rigLamp : null,
            bathView: bathMode ? { treatment: typeof bathHouse !== 'undefined' && bathHouse ?
              ({salt:1, amber:2, amethyst:3}[bathHouse.blend] || 0) : 0, mid: BATH_CX_COL * TILE + TILE, seconds: hearthToolTime,
              warmth: Math.min(1, Math.max(0, (bathThermalTemperature() - 20) / 22)) } : null,
            creekY: bathMode ? 0 : SKY_ROWS*TILE, glintTime: surfaceWind.age || 0, windTravel: surfaceWind.distance || 0,
            airborneSnow: snowDrawEnabled() ? snow.grains : null,
            dpr: dpr, worldScale: worldScale,
            canvasW: canvas.width, canvasH: canvas.height,
            viewW: viewW, viewH: viewH,
            regionMinX: rx0, regionMinY: ry0,
            regionMaxX: rx1, regionMaxY: ry1
          };
        },
        // Drilled tiles and tiles containing cast iron use one-pixel
        // open rows (2). Whole rock and air keep the cheap path.
        getTerrainBoreRows: castLiquidRows,
        ledgeInset: liquidLedgeInset,
        ledgeSlide: liquidLedgeSlide,
        fillTerrainSolid: function (originCol, originRow, w, h, out) {
          var k = 0;
          for (var r = 0; r < h; r++) {
            var wy = (originRow + r + 0.5) * TILE;
            for (var c = 0; c < w; c++) {
              var wx = (originCol + c + 0.5) * TILE;
              var tile = tileAt(originRow + r, originCol + c);
              out[k++] = (tile && tile.bore) || (castTiles.size && castTiles.has(castTileKey(originRow+r,originCol+c))) ? 2 : liquidTerrainTileSolid(tile, wx, wy) ? 1 : 0;
            }
          }
        },
        // Stage 8 — oil suction hook. The GPU drives the sim, but the pump
        // intake (which removes oil particles + fills the rig tank) stays
        // CPU-side: it owns particle removal + the oilGallons total, and
        // the GPU buffers mirror the CPU arrays each frame, so running it
        // here keeps everything coherent. liquidWGPU.update() calls this
        // once per frame with the clamped dt, in place of updateLiquids's
        // own updateOilSuction call.
        updateOilSuction: function (dt) { updateOilSuction(dt); },
        // Stage 8 — live game state for the GPU grid-update wake kernels +
        // the collide miner-silhouette test. Returns plain JS; the module
        // packs it into the GameParams uniform each frame. Charges carry
        // their own pressure front and rock shadows. Other radial wakes
        // keep their original 0.22 s lifetime and impulse.
        getGameState: function () {
          var pl = null;
          if (player && !gameWon) {
            // Use motion through the frame even when a landing, bank or
            // wall has already stopped the drive at its end.
            var sweep = rigMotion.owner === player && rigMotion.current ? rigMotion : null;
            pl = { active: !LIQUID_DBG_NO_PLAYER, x: player.x, y: player.y, dir: player.dir,
                   vx: sweep ? sweep.vx : 0, vy: sweep ? sweep.vy : 0, sweep: sweep, wet: player.waterFrac || 0, load: player.softLoad || 0,
                   hull: rigContactHull(), fan: bathMode ? null : p4Fan };
          }
          var rk = { active: false, intensity: 0, exDirX: 0, exDirY: 0, nozzles: null };
          if (player && rocketJetVisible()) {
            var ed = rocketExhaustDir();
            var nz = rocketNozzles();
            rk.active = true;
            rk.intensity = rocketIntensity;
            rk.exDirX = ed.x;
            rk.exDirY = ed.y;
            rk.nozzles = nz;
          }
          var ex = [];
          for (var i = 0; i < explosions.length && ex.length < 8; i++) {
            var e = explosions[i];
            if (e.blast) {
              // A long frame may still owe earlier substeps of the wave.
              if (e.t <= e.travel + 0.16 + LIQUID_LONGEST_FRAME) {
                ex.push({ cx: e.cx, cy: e.cy, r: e.reach, blastScale: liquidChargeSpeed(e),
                  age: e.t, travel: e.travel, wet: e.wet, limits: e.limits });
              }
              continue;
            }
            if (e.t > 0.22) continue;
            ex.push({
              cx: e.cx, cy: e.cy, r: e.r,
              blastScale: e.large ? 1050 : 660
            });
          }
          // Local entry splashes share the fluid kernel, never the list
          // of detonations that drives blast damage or FX.
          for (var hit = 0; hit < bombWaterWakes.length && ex.length < 8; hit++) {
            var wake = bombWaterWakes[hit];
            ex.push({ cx: wake.cx, cy: wake.cy, r: wake.reach, blastScale: wake.entrySpeed,
              age: wake.t, travel: wake.travel, wet: wake.wet, limits: wake.limits });
          }
          // v25.53 — the slime DISSOLVE release wake rides the explosion
          // channel (a tiny radial blast to the grid kernel as a body melts
          // into water). Read-only here: wall-clock gated so a paused jello
          // sim can't pump forever; jelloWaterDissolveFrame owns the expiry.
          if (jelloSplashWakes.length) {
            var nowW = performance.now();
            for (var wi = 0; wi < jelloSplashWakes.length && ex.length < 8; wi++) {
              var wk = jelloSplashWakes[wi];
              if (nowW - wk.t0 > 220) continue;
              ex.push({ cx: wk.cx, cy: wk.cy, r: wk.r, blastScale: wk.blast });
            }
          }
          // v26.04 — bath guests as moving fluid boundaries (the registry
          // is rebuilt each scene frame by bathGuestTick, empty outside).
          // v26.69: wild slime NPCs ride the same channel in the world.
          // the bath scene wins while it runs (world bodies are frozen
          // off-camera then), otherwise the NPC slot registry feeds in.
          var gs = (typeof bathGuestColliders !== 'undefined' &&
                    bathGuestColliders.length) ? bathGuestColliders
                 : ((typeof slimeNpcGuestsAny !== 'undefined' &&
                     slimeNpcGuestsAny) ? slimeNpcGuests : null);
          if (!bathMode && typeof liquidSkyGuestShapes === 'function') {
            gs = (gs || []).concat(liquidSkyGuestShapes(), surfaceSlimeGuests).slice(0, 8);
          }
          return { player: pl, rocket: rk, explosions: ex, guests: gs,
            wind: bathMode ? 0 : p4WindSpeed(), travel: surfaceWind.distance,
            airTime: surfaceWind.age, ground: SKY_ROWS * TILE };
        }
      }
    };
  }
  var liquidSurfacePools = { water: null, oil: null };
  var surfacePondBasins = [];
  var oilGallons = 0;         // sellable oil currently in the rig tank
  var oilSuckFx = [];         // short intake streaks from oil particles to pump
  var oilTankWarnTimer = 0;
  var damageFlashT = 0;       // 0..1 red-screen flash timer (decays); set on hull damage
  // Global hit-pause: when > 0, update() early-returns (game logic frozen)
  // while render() and smoke continue. Triggered by impactful events
  // (drill tile-break, hard landings) to give moments of perceived weight.
  // 2-3 frames at 60fps (~33-50ms) is the Hollow Knight / God of War range;
  // longer than that compounds into perceived input lag during drill chains.
  var hitPauseT = 0;
  var roverMode = null;       // active rover-drop state (see activateRoverDrop)
  // Win state is currently unused: the game has no win condition (the moon
  // run, the old win, was removed). Kept as an inert, never-true flag so the
  // internal guards that still reference it keep working.
  var gameWon = false;

  // ----- Dev mode -----
  // Press [`] (backtick) to toggle. When on:
  //   - All shop purchases are free (cost is deducted from a fake bottomless wallet)
  //   - Money display gets a "DEV" tag
  //   - State persists across reloads via localStorage so refreshing the page
  //     during development doesn't make you lose the toggle
  var devMode = false;  // v10.101 — off by default; perf tuning done
  // v13.13 — GPU probes (gpuProbe / gl.finish) are OFF by default even in
  // dev mode. gl.finish() is a hard CPU<->GPU sync: leaving it on serialises
  // the pipeline and the perf panel reports a framerate well below the real
  // one. Press 'G' in dev mode when you actually want the smoke/sky/liquid
  // GPU breakdown (accept that FPS reads low while it is on).
  var gpuProbeEnabled = false;

  // v11.2 — UI_NEW gates the legacy v10 chrome (HUD bar, shop modal,
  // toasts, banners, end-state overlays, floaters). When true the
  // game renders pure world: no HUD, no menus, no text. This is the
  // baseline for the v11 diegetic UI rebuild per UI_STYLE.md.
  // Things that stay regardless of UI_NEW:
  //   - mobile D-pad (still needed for play until the radial wheel ships)
  //   - dev perf overlay (gated by devMode)
  //   - damage screen flash (environmental, no text)
  var UI_NEW = true;

  // v11.3 — Console primitive (UI_STYLE.md §3). Bottom-edge instrument
  // panel that holds the new diegetic gauges. Stage 3 ships the
  // empty frame + bay slots; stage 4 fills the bays with instruments.
  var CONSOLE_HEIGHT_DESKTOP = 88;
  // Survival reads left to right first. Journey and balance are quieter.
  // Widths are proportions when a short landscape viewport compresses the rail.
  var CONSOLE_BAYS = [
    { id: 'fuel',  w: 154 },
    { id: 'hull',  w: 140 },
    { id: 'cargo', w: 176 },
    { id: 'depth', w: 116 },
    { id: 'speed', w: 104 },
    { id: 'cash',  w: 154 }
  ];
  // Speed caution thresholds retain the existing 60% / 82% reference bands.
  // MPH uses the same conversion as the fall-damage readout.
  var SPEEDO_MPH_MAX = 80;
  // Material colours from UI_STYLE.md §4.1.
  // v26.20 — GUNMETAL + BRASS, the owner-picked UI skin (store-theme-lab).
  // Cold desaturated blue-gray steel for every chrome surface; brass, gold
  // and the fixed signal colors stay warm ("cold machine, warm lit dials").
  // Same value structure as the old warm grays, hue moved to ~220.
  var UIMAT_PLATE_BASE       = '#333a44';
  var UIMAT_PLATE_HIGHLIGHT  = '#46505c';
  var UIMAT_PLATE_SHADOW     = '#232933';
  var UIMAT_RIVET_CORE       = '#4e5a68';
  var UIMAT_RIVET_RIM        = '#232933';
  var UIMAT_WELD             = '#566372';
  var UIMAT_BAY_RECESS       = '#272e38';
  var UIMAT_BAY_RECESS_DARK  = '#1a2028';
  var UIMAT_BAY_RECESS_LIGHT = '#333c48';
  var UI_OUTLINE             = '#0c0d10';   // near-black, cooled with the plates
  // Theme tokens for the UI kit (245) and any DOM chrome. One block to
  // re-skin: panels, insets, text tiers, the action gold, money, danger.
  var UIT_PANEL     = '#252a33';   // modal/panel field
  var UIT_PANEL_SEL = '#323947';   // selected row / active tab / raised chip
  var UIT_INSET     = '#14181f';   // recessed wells (lists, art stages)
  var UIT_INSET_DK  = '#0d1015';   // deepest recess shade
  var UIT_EDGE      = '#0a0c10';   // panel outlines
  var UIT_TEXT      = '#eee1b8';   // titles / stencil cream (warm on purpose)
  var UIT_BODY      = '#c9c7b8';   // body + secondary text
  var UIT_DIM       = '#929dac';   // secondary legends, AA on gunmetal panels
  var UIT_GOLD      = '#d9ad3f';   // the one action accent
  var UIT_GOLD_HI   = '#ffe066';   // accent hover
  var UIT_GOLD_TEXT = '#241a08';   // dark text on gold
  var UIT_MONEY     = '#e8c052';   // prices / cash
  var UIT_RED       = '#ec7058';   // shortfall / denied text (AA on the field)
  // Narrow screens use a taller survival row above a quieter journey row.
  var CONSOLE_ROW_STACKED = 72;
  function consoleStackCols() { return Math.ceil(CONSOLE_BAYS.length / 2); }
  // v23.53: In fullscreen the world zooms in (worldScale floors at 1.2 embedded
  // and rises to ~2.0 at a 1920-wide viewport) but the console is authored at a
  // fixed CSS-pixel size, so it reads too small once the world is zoomed in. Scale
  // the WHOLE console (frame + gauges + linework + fonts) up to track the world
  // zoom, gently (GAIN) and capped (MAX) so it never dominates the screen. The
  // scale is applied as a uniform transform in drawConsole, so detail stays crisp
  // rather than the bezels just stretching. Tunable; GAIN 0 = never grow.
  var CONSOLE_SCALE_GAIN = 0.7;   // fraction of the world-zoom delta the console takes on
  var CONSOLE_SCALE_MAX  = 1.6;   // hard cap on the console magnification
  // The camera can measure a proposed zoom before applying it. Rendering
  // and input keep measuring the actual scale throughout the transition.
  function consoleScale(zoom) {
    var ws = zoom || ((typeof worldScale === 'number' && worldScale > 0) ? worldScale : 1.2);
    var s = 1 + ((ws / 1.2) - 1) * CONSOLE_SCALE_GAIN;
    return Math.max(1, Math.min(CONSOLE_SCALE_MAX, s));
  }
  function consoleStacked(zoom) {
    // Six readable cells fit a short landscape screen at 540 logical px.
    // Portrait gets three generous columns instead of shrinking the type.
    var logicalW = viewW / consoleScale(zoom);
    return logicalW < (viewW > viewH ? 540 : 740);
  }
  // Un-scaled bar height (CSS px). consoleHeight() applies the scale so every
  // external consumer (d-pad, item wheel, smoke clip, shop layouts) reserves the
  // real on-screen height.
  function consoleBaseHeight(zoom) {
    if (consoleStacked(zoom)) return CONSOLE_ROW_STACKED * 2;
    return CONSOLE_HEIGHT_DESKTOP;
  }
  function consoleHeight(outdoors, zoom) {
    // The outdoor rail is one row, even below the old six-dial cutoff.
    // Keep the full canvas instruments in screens which still draw them.
    if (isMobile && viewW > viewH && viewH < 520 && (outdoors || (shopState === 'closed' && !ledgerOpen)))
      return viewH < 400 ? 58 : 64;
    return consoleBaseHeight(zoom) * consoleScale(zoom);
  }
  // Slim mounts terminate the continuous instrument field. Historic end-cap
  // styles remain available in the art bench with their original 24px width.
  var CONSOLE_CAP_W = 8;
  var CONSOLE_BODY_PAD = 12;
  var CONSOLE_MIN_BODY_W = 120;  // positive geometry during resize transients
  function consoleRect() {
    // v23.53: lay out in a logical space `scale`× smaller than the screen;
    // drawConsole magnifies the whole console by `scale` (× dpr) so it fills
    // the right on-screen footprint with crisp, uniformly-scaled detail. At
    // scale 1 (embedded) this is identical to the old screen-space layout.
    var scale = consoleScale();
    var lvW = viewW / scale;        // logical viewport width
    var lvH = viewH / scale;        // logical viewport height
    var h = consoleBaseHeight();    // logical (un-scaled) bar height
    var stacked = consoleStacked();
    var capW = typeof consoleCapStyleId === 'number' && consoleCapStyleId !== 7 ? 24 : CONSOLE_CAP_W;
    var bodyW;
    if (stacked) {
      // Three equal columns spread across phones, capped on tablet portrait.
      bodyW = Math.min(lvW, 660) - capW * 2;
    } else {
      var totalBayW = 0;
      for (var j = 0; j < CONSOLE_BAYS.length; j++) totalBayW += CONSOLE_BAYS[j].w;
      bodyW = totalBayW + CONSOLE_BODY_PAD * 2;
    }
    var consoleW = bodyW + capW * 2;
    if (consoleW > lvW) {
      consoleW = lvW;
      bodyW = consoleW - capW * 2;
    }
    // A near-zero viewW (a resize or layout transient, a minimized or
    // collapsed window) drives the clamp above negative, which makes the
    // stacked per-bay widths, and the gauge arc radii derived from them,
    // go negative and throw. Floor the body so every bay rect stays positive.
    if (bodyW < CONSOLE_MIN_BODY_W) {
      bodyW = CONSOLE_MIN_BODY_W;
      consoleW = bodyW + capW * 2;
    }
    var x = Math.floor((lvW - consoleW) / 2);
    var y = lvH - h;
    return {
      x: x, y: y, w: consoleW, h: h,
      bodyX: x + capW, bodyY: y, bodyW: bodyW, bodyH: h,
      capW: capW, stacked: stacked,
      scale: scale, viewW: lvW, viewH: lvH
    };
  }
  try {
    // v10.79 — only override the default when there's an explicit
    // stored value; bare-unset means "use the new default" so a fresh
    // mobile install doesn't silently flip to off.
    if (window.localStorage) {
      var _dm = window.localStorage.getItem('sluice_devmode');
      if (_dm === '0') devMode = false;
      else if (_dm === '1') devMode = true;
    }
    // v11.76 — ?dev=1 in the URL force-enables dev mode so the perf overlay
    // is reachable on touch devices that have no backtick key. v14.22 — also
    // accepts ?dev=true; setDevMode() is re-fired at boot (below) so the
    // localStorage persist + panel sync run through the normal path.
    if (window.location && /[?&]dev=(1(?!\d)|true)/i.test(window.location.search)) {
      devMode = true;
    }
    // v11.80 — ?stress=N renders the frame N times/tick (perf measurement).
    if (window.location) {
      var _sm = window.location.search.match(/[?&]stress=(\d+)/);
      if (_sm) PERF_STRESS = Math.max(1, Math.min(20, parseInt(_sm[1], 10)));
    }
  } catch (e) { /* localStorage may be unavailable in strict-privacy modes */ }
  function setDevMode(on) {
    devMode = !!on;
    if (devMode) devFitRig();
    else devReturnRig();
    try {
      if (!SAVE_DISABLED && window.localStorage) {
        // Persist both states (was: removeItem on off → reverted to default
        // next reload). Now an explicit off stays off.
        window.localStorage.setItem('sluice_devmode', devMode ? '1' : '0');
      }
    } catch (e) {}
    // Show / hide the chimney-smoke preset panel along with dev mode.
    // The function is defined later in the file; guard for hoist order.
    if (typeof syncFireplacePresetPanel === 'function') syncFireplacePresetPanel();
    // v14.22 — show/hide the on-screen TUNE button (mobile dev access) with
    // dev mode. Defined later in the file; guard for hoist order.
    if (typeof gmTuningButtonSync === 'function') gmTuningButtonSync();
    if (typeof perfLive !== 'undefined' && perfLive) perfLiveSync();
  }

  // v25.9 — the read-only perf overlay is shown when dev mode is on OR (on a
  // touch device) when the DEBUG_PERF_ON_MOBILE diagnostic flag is set. Kept
  // separate from devMode so a phone can show the perf panel for profiling
  // without the free-purchase / money cheat that full dev mode brings. The perf
  // instrumentation runs every frame regardless (see perfMark), so the numbers
  // are real either way. isMobile is assigned later in this file but resolves at
  // call time (this runs from the render loop), so the late binding is fine.
  function perfOverlayOn() {
    return devMode || (DEBUG_PERF_ON_MOBILE && typeof isMobile !== 'undefined' && isMobile);
  }

  // ----- Game frame rate and performance overlay state -----
  var perfFps = 0;
  var perfFrameMs = 0;
  var perfFrameSamples = [];
  var buildReadout = document.getElementById('gm-build-readout');
  var buildFps = document.getElementById('gm-build-fps');
  var nextBuildFpsAt = 0;
  if (buildReadout) document.getElementById('gm-build-version').textContent = GAME_VERSION;

  function resetFrameRateReadout() {
    perfFrameSamples.length = 0;
    nextBuildFpsAt = 0;
    if (buildReadout && !buildReadout.hidden) buildReadout.hidden = true;
  }

  function sampleFrameRate(time) {
    var previous = perfFrameSamples[perfFrameSamples.length - 1];
    perfFrameSamples.push(time);
    while (perfFrameSamples.length > 1 && perfFrameSamples[0] < time - 1000) perfFrameSamples.shift();
    perfFps = perfFrameSamples.length - 1;
    // Observed callback reference, reset when the display context changes.
    perfFpsCap = Math.max(perfFpsCap, perfFps);

    if (!buildReadout || time < nextBuildFpsAt || previous === undefined) return;
    // Keep the last interval if a slow frame used the entire sample window.
    var elapsed = time - (perfFps ? perfFrameSamples[0] : previous);
    if (elapsed < 500) return;
    var reading = Math.round(1000 * (perfFps || 1) / elapsed) + ' FPS';
    if (buildFps.textContent !== reading) buildFps.textContent = reading;
    if (buildReadout.hidden) buildReadout.hidden = false;
    nextBuildFpsAt = time + 500;
  }

  var perfChunkRebuilds = 0;
  var perfUpdateMs = 0;
  var perfRenderMs = 0;
  var perfSmokeMs = 0;

  // Per-subsystem timing — buckets[name] is the smoothed ms/frame for that
  // named system. Used by drawPerfOverlay to show the top-N offenders so
  // we know what's actually slow instead of guessing. The instrumentation
  // is on every frame (dev mode or not) — the overhead is two
  // performance.now() calls + one multiply-add per measured block, which
  // is sub-microsecond and effectively free.
  //
  // Plain dictionaries, not objects with a layout. A fresh one every frame,
  // filled in a different order with zeros and decimals, had V8 rework its
  // layouts a thousand times a minute, a hitch made by the hitch meter.
  function perfNewBuckets() { return Object.create(null); }
  var perfBuckets = perfNewBuckets();
  // v14.21 — raw + peak-hold companions to the EMA buckets. perfBucketsRaw is
  // this frame's unsmoothed dt per block (reset at the top of loop()), used to
  // attribute a one-frame hitch to a culprit before the EMA averages it away.
  // perfBucketsPk snaps up instantly and decays slowly so a brief spike is
  // still readable on the panel after it has passed.
  var perfBucketsRaw = perfNewBuckets();
  var perfBucketsPk = perfNewBuckets();
  function perfMark(name, t0) {
    perfRecord(name, performance.now() - t0);
  }
  function perfRecord(name, dt) {
    perfBuckets[name] = (perfBuckets[name] || 0) * 0.9 + dt * 0.1;
    perfBucketsRaw[name] = dt;
    var pk = perfBucketsPk[name] || 0;
    perfBucketsPk[name] = dt > pk ? dt : pk * 0.96;   // snap up, slow decay
  }
  function perfDecayIdleBuckets() {
    // Cached instruments may go seconds without a draw. Their last repaint
    // cost must fade on those idle frames, just like a timer recorded as zero.
    for (var name in perfBuckets) {
      if (perfBucketsRaw[name] === undefined) {
        perfBuckets[name] *= 0.9;
        perfBucketsPk[name] *= 0.96;
      }
    }
  }
  // v12.4 — GPU-time probe (dev mode only). The perfMark buckets above time
  // CPU command-issue only; on a GPU-bound frame the real cost is the GPU
  // executing those commands — invisible to performance.now() because WebGL
  // is async. gpuProbe brackets a smoke-pipeline section and calls
  // gl.finish() to drain the GPU, so the elapsed time includes real GPU
  // execution. gl.finish() serialises CPU<->GPU, so this only runs in devMode.
  var gpuBuckets = {};
  var gpuBucketsPeak = {};
  var _smokeProbeGL = null;
  function smokeProbeGL() {
    if (smokeWGPUDriving) return null;
    if (!_smokeProbeGL && smokeFluidCanvas) {
      try {
        _smokeProbeGL = smokeFluidCanvas.getContext('webgl2') ||
                        smokeFluidCanvas.getContext('webgl') ||
                        smokeFluidCanvas.getContext('experimental-webgl') || null;
      } catch (e) { _smokeProbeGL = null; }
    }
    return _smokeProbeGL;
  }
  // v12.5 — generalised: caller passes the GL context whose command queue to
  // drain (gl.finish), so one probe can cover any WebGL subsystem.
  function gpuProbe(name, t0, gl) {
    // v13.13 — opt-in. The gl.finish() below is a hard CPU<->GPU sync; left
    // on it serialises the pipeline and the panel reports a framerate well
    // below the real one. Off unless 'G' is pressed in dev mode.
    if (!gpuProbeEnabled) return;
    // v14.15 — gl.finish only drains a WebGL context. The smoke + water
    // sims are WebGPU now (no finish()); their callers pass gl = null, so
    // bail rather than record CPU command-issue time into a "GPU" bucket
    // and lie. WebGPU GPU time is measured separately by probeWebGPUGpu().
    // This probe still covers the WebGL subsystems — the sky, and smoke /
    // liquid only while they are on their pre-WebGPU fallback paths.
    if (!gl || typeof gl.finish !== 'function') return;
    gl.finish();
    var v = (gpuBuckets[name] || 0) * 0.9 + (performance.now() - t0) * 0.1;
    gpuBuckets[name] = v;
    // Peak-hold — snaps up instantly, decays slowly (~3s) so a cost measured
    // mid-manoeuvre is still on the panel after you stop flying to read it.
    var pk = gpuBucketsPeak[name] || 0;
    gpuBucketsPeak[name] = v > pk ? v : pk * 0.992;
  }
  // BLIND SPOT: gpuProbe drains only the render queue of the single GL
  // context passed in. It cannot see the browser compositor merging the
  // stacked DOM-layer canvases onto the page (see the render-architecture
  // note at the top of the file) — so it can read ~0 while an oversized
  // layer canvas is the frame's dominant cost.
  // Async WebGPU queue completion latency, not GPU execution time. The
  // interval includes queued work plus browser delivery of the callback;
  // a busy main thread can inflate it even after the GPU has finished.
  // It covers this WebGPU device, not smoke running on a WebGL context.
  // Keep one outstanding query and avoid a synchronous gl.finish stall.
  var gpuWebGPUMs = 0;
  var _gpuWebGPUInFlight = false;
  function probeWebGPUGpu() {
    if (_gpuWebGPUInFlight) return;   // keep exactly one probe outstanding
    var dev = (liquidWGPU && liquidWGPU.device) ||
              (smokeWGPU && smokeWGPU.device) || null;
    if (!dev || !dev.queue || typeof dev.queue.onSubmittedWorkDone !== 'function') return;
    _gpuWebGPUInFlight = true;
    var t0 = performance.now();
    dev.queue.onSubmittedWorkDone().then(function () {
      gpuWebGPUMs = gpuWebGPUMs * 0.9 + (performance.now() - t0) * 0.1;
      _gpuWebGPUInFlight = false;
    }, function () { _gpuWebGPUInFlight = false; });
  }
  // v10.75 — rolling-window frame-time ring for min/max/p99 stats in
  // the debug overlay. 120 entries ≈ 2 seconds at 60fps so the numbers
  // react quickly to a new spike without being too jittery to read.
  var perfFrameRing = new Float32Array(120);
  var perfIntervalRing = new Float32Array(120);
  var perfIntervalRingIdx = 0;
  var perfIntervalRingFilled = 0;
  var perfFrameRingIdx = 0;
  var perfFrameRingFilled = 0;
  function perfPushFrame(ms, intervalMs) {
    perfFrameRing[perfFrameRingIdx] = ms;
    perfFrameRingIdx = (perfFrameRingIdx + 1) % perfFrameRing.length;
    if (perfFrameRingFilled < perfFrameRing.length) perfFrameRingFilled++;
    if (intervalMs > 0 && isFinite(intervalMs)) {
      perfIntervalRing[perfIntervalRingIdx] = intervalMs;
      perfIntervalRingIdx = (perfIntervalRingIdx + 1) % perfIntervalRing.length;
      if (perfIntervalRingFilled < perfIntervalRing.length) perfIntervalRingFilled++;
    }
  }
  function perfFrameStats() {
    return perfRingStats(perfFrameRing, perfFrameRingFilled);
  }
  function perfIntervalStats() {
    return perfRingStats(perfIntervalRing, perfIntervalRingFilled);
  }
  function perfRingStats(ring, n) {
    if (n === 0) return { min: 0, max: 0, p99: 0, avg: 0 };
    var min = Infinity, max = 0, sum = 0;
    var copy = new Float32Array(n);
    for (var i = 0; i < n; i++) {
      var v = ring[i];
      copy[i] = v;
      if (v < min) min = v;
      if (v > max) max = v;
      sum += v;
    }
    // Quick partial sort for p99 — Array.sort would clone & box, this
    // is fine for n=120.
    Array.prototype.sort.call(copy, function (a, b) { return a - b; });
    var p99 = copy[Math.floor(n * 0.99)] || max;
    return { min: min, max: max, p99: p99, avg: sum / n };
  }

  // v14.21 — perf DIAGNOSIS. The panel above is all EMA-smoothed, so a
  // one-frame hitch averages away and there is no verdict naming the cause.
  // The vars + helpers below let the overlay say WHAT is slow, not just THAT
  // it is slow.
  //
  // perfFpsCap is the best callback rate in this display context. It is a
  // browser-clock reference, not a measurement of physical presentation.
  // perfHitch — the worst recent frame: its total CPU ms, when it happened,
  //   and a snapshot of the top-6 raw bucket costs from that frame so the
  //   overlay can show what was expensive ON the hitch frame specifically.
  var perfFpsCap = 0;
  // This is a callback-rate reference. Windows can schedule callbacks from
  // another monitor's clock, so it must not be presented as measured Hz.
  var perfDisplayKey = '', perfDisplayCheckAt = 0;
  function perfObserveDisplay(key) {
    if (key === perfDisplayKey) return;
    if (perfDisplayKey) {
      perfFpsCap = 0;
      resetFrameRateReadout();
      perfIntervalRingFilled = 0;
    }
    perfDisplayKey = key;
  }
  var perfHitch = { ms: 0, at: -99999, buckets: null };

  // Top-6 [name, ms] from this frame's RAW buckets, sorted desc. Captured
  // into perfHitch so a spike's breakdown survives the EMA.
  function perfSnapshotRaw() {
    var arr = [];
    for (var k in perfBucketsRaw) {
      if (Object.prototype.hasOwnProperty.call(perfBucketsRaw, k)) {
        arr.push([k, perfBucketsRaw[k]]);
      }
    }
    arr.sort(function (a, b) { return b[1] - a[1]; });
    return arr.slice(0, 6);
  }

  // v14.22 — microstutter metric. Average fps can sit on the refresh cap
  // while the game still FEELS bad because frame times spike often. A frame
  // counts as "janky" when it runs longer than 1.35 times the callback interval
  // (capMs). jankPct is the share of janky frames in the ring; low1 is the
  // 1%-low fps (1000 / p99) — the slow tail the average hides. Shared by the
  // Smoothness row and perfDiagnose() so both read the same numbers.
  function perfJankStats() {
    // Frame arrival intervals include GPU/compositor and scheduling stalls.
    // CPU submission time alone can report smooth play while frames are missed.
    var filled = perfIntervalRingFilled;
    var capMs = perfFpsCap > 0 ? 1000 / perfFpsCap : 16.7;
    var jankThresh = capMs * 1.35;
    var jankCount = 0;
    for (var ji = 0; ji < filled; ji++) {
      if (perfIntervalRing[ji] > jankThresh) jankCount++;
    }
    var jankPct = filled > 0 ? (jankCount / filled) * 100 : 0;
    var p99 = perfIntervalStats().p99;
    var low1 = p99 > 0 ? 1000 / p99 : 0;
    return { jankPct: jankPct, low1: low1 };
  }

  // Returns { verdict, colour, cause }. The verdict is the headline; the
  // cause is a short human string naming the dominant offender. interval is
  // the real frame budget (1000/fps); cpu is the EMA JS cost; gap is whatever
  // is left = GPU exec + compositing + vsync idle. Healthy = fps within 10%
  // of the best fps ever seen (i.e. sitting on the refresh cap).
  function perfDiagnose() {
    var interval = perfFps > 0 ? 1000 / perfFps : 0;
    var cpu = perfFrameMs;                       // EMA CPU frame ms
    var gap = Math.max(0, interval - cpu);       // GPU exec + compositing + vsync idle
    var healthy = (perfFps <= 0) ||
                  (perfFpsCap > 0 && perfFps >= perfFpsCap * 0.90);
    if (healthy) {
      // v14.22 — fps is on the cap, but check for microstutter: if a chunk
      // of recent frames hitched (jankPct > 6) the average is lying and the
      // game feels rough. Flag MICROSTUTTER instead of HEALTHY.
      var _jank = perfJankStats();
      if (_jank.jankPct > 6) {
        return {
          verdict: 'MICROSTUTTER', colour: '#ffcc44',
          cause: _jank.jankPct.toFixed(0) + '% janky frames — see WORST FRAME'
        };
      }
      return {
        verdict: 'HEALTHY', colour: '#66ff66',
        cause: 'capped ~' + Math.round(perfFpsCap) + ' fps'
      };
    }
    if (cpu >= gap) {
      // Name the heaviest measured phase below the whole-render aggregate.
      // These wall times include any wait inside a graphics API call.
      var topName = '—', topMs = 0;
      for (var k in perfBuckets) {
        if (!Object.prototype.hasOwnProperty.call(perfBuckets, k)) continue;
        if (k === 'render.total') continue;
        if (perfBuckets[k] > topMs) { topMs = perfBuckets[k]; topName = k; }
      }
      return {
        verdict: 'MAIN THREAD', colour: '#ff6666',
        cause: topName + ' ' + topMs.toFixed(1) + 'ms'
      };
    }
    return {
      verdict: 'FRAME DELIVERY', colour: '#ff6666',
      cause: 'GPU / compositor / scheduling'
    };
  }

  // v23.39 — top-N EMA buckets [name, ms], sorted desc. Shared by the console
  // A/B log and the overlay so both rank the same way.
  function perfTopBuckets(n) {
    var arr = [];
    for (var k in perfBuckets) {
      if (Object.prototype.hasOwnProperty.call(perfBuckets, k)) arr.push([k, perfBuckets[k]]);
    }
    arr.sort(function (a, b) { return b[1] - a[1]; });
    return arr.slice(0, n || 6);
  }
  // v23.39 — dump the active perf-toggle config + the trailing-average perf of
  // the config we are LEAVING to the console, so flipping a toggle leaves an
  // A/B history you can copy out. Called on the 'K' flip; the on-screen
  // capture/compare (v23.40) is the rigorous before/after.
  function perfLogConfig(reason) {
    if (typeof console === 'undefined' || !console.log) return;
    var fs = perfFrameStats();
    var jk = perfJankStats();
    var top = perfTopBuckets(3).map(function (e) { return e[0] + ' ' + e[1].toFixed(1); }).join(', ');
    console.log('[perf] ' + (reason || 'config') +
      '  | idleSkip=' + (PERF_SMOKE_IDLE_SKIP ? 1 : 0) +
      ' obstacleDirty=' + (PERF_SMOKE_OBSTACLE_DIRTY ? 1 : 0) +
      '  | ' + perfFps + 'fps  cpu ' + perfFrameMs.toFixed(1) + 'ms  p99 ' + fs.p99.toFixed(1) +
      '  jank ' + jk.jankPct.toFixed(0) + '%  (prev-config avg)' +
      '  | top: ' + top);
  }

  // v23.40 — A/B snapshot + compare. '[' grabs the live perf stats into slot A
  // (a baseline), ']' into slot B; the overlay shows both + the B-A delta so a
  // toggle change is MEASURED, not eyeballed. Each capture also logs to the
  // console so a session keeps a copyable A/B history.
  var perfAB = { a: null, b: null };
  function perfCaptureSnapshot() {
    var fs = perfIntervalStats();
    var jk = perfJankStats();
    return {
      at: performance.now(),
      fps: perfFps,
      avg: fs.avg > 0 ? 1000 / fs.avg : 0,
      cpu: perfFrameMs,
      p99: fs.p99,
      jank: jk.jankPct,
      low1: jk.low1,
      gpu: gpuWebGPUMs,
      idle: PERF_SMOKE_IDLE_SKIP ? 1 : 0,
      obs: PERF_SMOKE_OBSTACLE_DIRTY ? 1 : 0,
      top: perfTopBuckets(5)
    };
  }
  function perfCaptureAB(slot) {
    var s = perfCaptureSnapshot();
    perfAB[slot] = s;
    if (typeof console !== 'undefined' && console.log) {
      var topStr = s.top.slice(0, 3).map(function (e) { return e[0] + ' ' + e[1].toFixed(1); }).join(', ');
      console.log('[perf A/B] captured ' + slot.toUpperCase() +
        '  idleSkip=' + s.idle + ' obstacleDirty=' + s.obs +
        '  | ' + s.fps + 'fps (avg ' + s.avg.toFixed(0) + ')  cpu ' + s.cpu.toFixed(1) +
        '  p99 ' + s.p99.toFixed(1) + '  jank ' + s.jank.toFixed(0) + '%  gpu ' + s.gpu.toFixed(1) +
        '  | top: ' + topStr);
    }
  }

  // v23.41 — Deterministic benchmark run. 'O' starts a fixed-duration auto-fly:
  // the rig jetpacks UP for the first half of the window then releases for the
  // second, sweeping sky -> deck while its exhaust + rocket plume drive a heavy,
  // repeatable smoke load (the exact subsystem the Stage-1 toggles target). Over
  // the window it accumulates per-frame ms (min/max/avg/p99), jank, and the
  // run-average of every perf bucket, then prints a report. Run it from the same
  // spot with config A, flip a toggle, rerun: the two reports compare under an
  // identical scripted load instead of an eyeballed live scene.
  var benchState = {
    running: false, t: 0, dur: 8, frames: 0,
    msSum: 0, msMin: 1e9, msMax: 0, jank: 0, capMs: 16.7,
    bucketSum: {}, sampleN: 0, startCfg: '', result: null, resultAt: 0
  };
  var benchSamples = null;
  function benchStart(opts) {
    if (!benchSamples) benchSamples = new Float32Array(2048);
    benchState.running = true;
    benchState.t = 0; benchState.frames = 0;
    benchState.msSum = 0; benchState.msMin = 1e9; benchState.msMax = 0;
    benchState.jank = 0;
    benchState.capMs = perfFpsCap > 0 ? 1000 / perfFpsCap : 16.7;
    benchState.bucketSum = {}; benchState.sampleN = 0;
    // v25.31 — harness options: noFly = measure the CURRENT scene as-is (no
    // scripted jetpack), dur = window seconds. The 'O' key keeps the classic
    // 8s auto-fly; the perf harness benches arbitrary scenes with noFly.
    benchState.fly = !(opts && opts.noFly);
    benchState.dur = (opts && opts.dur > 0) ? opts.dur : 8;
    benchState.startCfg = 'idleSkip=' + (PERF_SMOKE_IDLE_SKIP ? 1 : 0) +
                          ' obstacleDirty=' + (PERF_SMOKE_OBSTACLE_DIRTY ? 1 : 0) +
                          (benchState.fly ? '' : ' noFly');
  }
  function benchAbort() {
    benchState.running = false;
    keys[' '] = false; if (typeof dpad !== 'undefined' && dpad) dpad.up = false;
  }
  function benchTick(frameMs, dt) {
    if (!benchState.running) return;
    // Bail if the scene is no longer the auto-fly (shop opened / dead): the
    // window would aggregate an unrepresentative scene.
    if (shopState !== 'closed' || gameOver) { benchAbort(); return; }
    benchState.t += dt;
    benchState.frames++;
    benchState.msSum += frameMs;
    if (frameMs < benchState.msMin) benchState.msMin = frameMs;
    if (frameMs > benchState.msMax) benchState.msMax = frameMs;
    if (frameMs > benchState.capMs * 1.35) benchState.jank++;
    if (benchState.sampleN < benchSamples.length) benchSamples[benchState.sampleN++] = frameMs;
    for (var k in perfBucketsRaw) {
      if (Object.prototype.hasOwnProperty.call(perfBucketsRaw, k)) {
        benchState.bucketSum[k] = (benchState.bucketSum[k] || 0) + perfBucketsRaw[k];
      }
    }
    // Scripted auto-fly: jetpack up for the first half, release for the second.
    // Sets the same up-intent a key/d-pad would, so the real movement + thrust +
    // smoke code drives it (dev mode keeps fuel topped up, so it sustains).
    // noFly benches (harness) leave the inputs alone and measure the scene as-is.
    if (benchState.fly) {
      var up = benchState.t < benchState.dur * 0.5;
      keys[' '] = up;
      if (typeof dpad !== 'undefined' && dpad) dpad.up = up;
    }
    if (benchState.t >= benchState.dur) benchFinish();
  }
  function benchFinish() {
    benchState.running = false;
    keys[' '] = false; if (typeof dpad !== 'undefined' && dpad) dpad.up = false;
    var n = benchState.frames || 1;
    var avgMs = benchState.msSum / n;
    var avgFps = avgMs > 0 ? 1000 / avgMs : 0;
    var p99 = benchState.msMax, sn = benchState.sampleN;
    if (sn > 0) {
      var copy = benchSamples.slice(0, sn);
      Array.prototype.sort.call(copy, function (a, b) { return a - b; });
      p99 = copy[Math.floor(sn * 0.99)] || benchState.msMax;
    }
    var jankPct = (benchState.jank / n) * 100;
    var bb = [];
    for (var bk in benchState.bucketSum) {
      if (Object.prototype.hasOwnProperty.call(benchState.bucketSum, bk)) bb.push([bk, benchState.bucketSum[bk] / n]);
    }
    bb.sort(function (a, b) { return b[1] - a[1]; });
    benchState.result = {
      dur: benchState.t, frames: n, avgFps: avgFps, avgMs: avgMs,
      min: benchState.msMin, max: benchState.msMax, p99: p99, jank: jankPct,
      cfg: benchState.startCfg, top: bb.slice(0, 8)
    };
    benchState.resultAt = performance.now();
    if (typeof console !== 'undefined' && console.log) {
      console.log('[perf BENCH] ' + benchState.t.toFixed(1) + 's  ' + n + ' frames  | ' + benchState.startCfg);
      console.log('  avg ' + avgFps.toFixed(1) + 'fps (' + avgMs.toFixed(2) + 'ms)  min ' +
        benchState.msMin.toFixed(1) + '  max ' + benchState.msMax.toFixed(1) + '  p99 ' +
        p99.toFixed(1) + '  jank ' + jankPct.toFixed(1) + '%');
      for (var i = 0; i < benchState.result.top.length; i++) {
        console.log('  ' + (i + 1) + '. ' + benchState.result.top[i][0] + '  ' + benchState.result.top[i][1].toFixed(2) + 'ms avg');
      }
    }
  }

  // ----- Headless-harness export (same spirit as window.__jello) -----
  // The perf work is measured by a headless-Chrome harness (the preview pauses
  // RAF): it benches arbitrary scenes via benchStart({noFly}) and reads the
  // result + live EMA buckets numerically. Read-only apart from the bench
  // driver; registering this changes nothing about gameplay.
  try {
    window.__perf = {
      benchStart: benchStart,
      benchAbort: benchAbort,
      bench: function () { return benchState.result; },
      running: function () { return benchState.running; },
      buckets: function () {
        var o = {}, k;
        for (k in perfBuckets) if (Object.prototype.hasOwnProperty.call(perfBuckets, k)) o[k] = +perfBuckets[k].toFixed(3);
        return o;
      },
      hiddenTerrain: function () { return { chunks: terrainHiddenChunks, tiles: terrainHiddenTiles }; },
      terrainSubmission: function () { return { direct: terrainDirectDraws, batches: terrainBatchDraws,
        builds: terrainBatchBuilds, cacheEntries: terrainBatchCount, bytes: terrainBatchBytes }; }
    };
  } catch (e) {}

  // ----- Shop scroll state -----
  // The shop has grown well past one screenful on small mobile viewports.
  // shopScroll is the vertical pixel offset (0 = top, max = bottom of items
  // list aligned with bottom of viewport). Updated by wheel events on
  // desktop and touch-drag inside the items region on mobile.
  var shopScroll = 0;
  var shopScrollMax = 0;
  var shopDrag = null;        // { startY, startScroll, lastY, lastT, vy } when actively dragging
  var drilling = null;
  var gameOver = false;
  var deathInfo = null;
  // Death-only clock: the frozen-world rig burst, then the recovery panel.
  var deathPhaseT = 0;
  var shopOpen = false;
  // v11.12 — Walk-up shop state machine (UI_STYLE.md §15). Proximity-driven:
  // walking the rig within range of the shop building sets state to 'floor';
  // walking away returns to 'closed'. No E/P key toggle in UI_NEW. Sub-pages
  // ('workshop' | 'shelf' | 'board') are pushed by clicking a station from
  // the floor and popped by the back-arrow. shopState is independent from
  // legacy shopOpen — they never both run.
  var shopState = 'closed';
  var shopEnterT = 0;       // 0..1 camera-push ramp on enter
  var shopExitT  = 0;       // 0..1 camera-push ramp on exit
  // v11.37 — Animated shop door + fly-up-to-enter mechanic. shopDoorT
  // ramps 0..1 as the player approaches; the doors slide open. Entry
  // only fires when shopDoorT > 0.55 AND the player's body is hovering
  // in the door rect (feet above the deck), so driving past on the
  // ground no longer triggers the shop.
  var shopDoorT = 0;
  // v15.1 — warm doorway light-spill ramp; 0..1 as the rig parks in the
  // shop entry zone. Drives drawShopDoorGlow() — the diegetic "step in"
  // affordance that replaced the old yellow chevron.
  var shopGlowT = 0;
  var msgTimer = 0;
  var msgText = '';
  var restartConfirmT = 0;
  var drillBlockMsgCool = 0;
  var magmaWarnTimer = 0;
  var fuelWarnTimer = 0;
  var cargoFullWarnTimer = 0;
  var lastLayer = null;
  var layerBanner = null;
  var screenW, screenH;
  var scale = 1;
  var lastFrameDt = 1 / 60;
  // Manual pause stops the loop; demo activity separately gates scheduling
  // when the page loses focus or the canvas leaves the viewport.
  var gamePaused = false;
  // Orientation blocks play independently so rotating cannot undo a pause.
  var mobileLandscapeBlocked = false;
  var gameRafId = 0;
  // v17.84: boot-pause toggle. When true, the loop runs the intro warmup (so
  // the world renders behind it) then drops into the pause menu until the player
  // clicks Resume. As of v23.53 the default is false: boot straight into play (owner asked
  // not to start paused). Flip to true to restore the boot-pause menu.
  // bootPauseFired is the one-shot guard.
  var startInPause = false;
  var bootPauseFired = false;
  // Harness lever for manual and boot pauses. Activity still gates scheduling.
  var PAUSE_DISABLED = (function () {
    try { return /[?&]nopause=1/.test(window.location.search); } catch (e) { return false; }
  })();
  // Shared pause-overlay reveal — used by pauseGame and the boot-pause trigger.
  // `sub` is the contextual subtitle line (falsy hides it).
  function showPauseOverlay(sub) {
    var ov = document.getElementById('game-pause');
    if (!ov) return;
    var s = document.getElementById('gm-pause-sub');
    if (s) s.textContent = sub === 'window lost focus' ? 'Paused while you were away.' : sub || '';
    // v24.126: autosave status on the pause card (saveStatusLine, 047-save.js).
    // Snapshot at pause time; the loop is stopped so it doesn't tick.
    var sv = document.getElementById('gm-pause-save');
    if (sv) sv.textContent = (typeof saveStatusLine === 'function') ? saveStatusLine() : '';
    ov.classList.add('is-visible');
    ov.setAttribute('aria-hidden', 'false');
  }
  var keys = {};
  var touch = { active: false, x: 0, y: 0, startX: 0, startY: 0 };
  var dpad = { left: false, right: false, up: false, down: false };
  // ===== The ONE flight model (v25.49 rebuild) =====
  // Read by update() in 080; registered as the 'fly' GM group (press L in dev
  // mode; the FLY FEEL preset strip is pinned at the top of the panel).
  // Upright rig, axis-aligned thrust, and the SAME numbers above ground and
  // underground: no modes, no handoff band. The one asymmetry is 'catch',
  // a thrust multiplier that only applies while FALLING, so a long fall
  // arrests visibly faster than the (gentle) launch accelerates.
  // Feel math at defaults, booster tier 1, full spool:
  //   lit gravity  = gravity*(1-gravRelief)         = 532 px/s^2
  //   net climb    = climbForce - 532               = 348 px/s^2 (soft launch)
  //   sustained    = |climbTerm|*(1-532/climbForce) ~= 166 px/s
  //   net arrest   = climbForce*catch - 532         = 832 px/s^2
  //                  (a full 740 px/s fall dies in ~0.9 s, ~330 px eaten)
  var flyTune = {
    // --- vertical ---
    gravity:    760,   // px/s^2 pull (unlit); lit pull = gravity*(1-gravRelief)
    gravRelief: 0.30,  // fraction of gravity removed at full thrust spool
    maxFall:    740,   // px/s terminal fall
    climbForce: 880,   // px/s^2 peak thrust at booster tier 1, full spool
    climbTerm:  -420,  // px/s sustained-climb headroom anchor (envelope, not clamp)
    catch:      1.55,  // thrust multiplier while FALLING (vy > 0): the arrest lever
    // --- horizontal (direct authority everywhere) ---
    acc:       950,    // px/s^2 steering authority
    speed:     290,    // px/s cruise cap; input never pushes past, earned overspeed kept
    fric:      300,    // px/s^2 no-input bleed
    revBoost:  1.9,    // authority multiplier while opposing your own vx
    overBleed: 0.55,   // 1/s exp decay on speed past the cap
    // --- visual ---
    tilt:      0.34    // rad bank lean while steering (a lean, not physics)
  };
  // One-click feel bundles for the pinned FLY FEEL strip (370). Default MUST
  // equal the flyTune literals above so the strip's exact-match highlight
  // lights the active preset. Miner is the deliberate hedge for the biggest
  // rebuild delta: it restores the old tight underground horizontal (cap 210,
  // hard stops) if the unified 290 cruise feels too hot in tunnels.
  var FLY_PRESETS = {
    Default: { gravity: 760, gravRelief: 0.30, maxFall: 740, climbForce: 880,  climbTerm: -420, catch: 1.55, acc: 950,  speed: 290, fric: 300, revBoost: 1.9, overBleed: 0.55, tilt: 0.34 },
    Floaty:  { gravity: 620, gravRelief: 0.42, maxFall: 640, climbForce: 820,  climbTerm: -380, catch: 1.40, acc: 800,  speed: 260, fric: 170, revBoost: 1.6, overBleed: 0.40, tilt: 0.30 },
    Freight: { gravity: 880, gravRelief: 0.22, maxFall: 800, climbForce: 1080, climbTerm: -340, catch: 1.80, acc: 700,  speed: 250, fric: 390, revBoost: 1.5, overBleed: 0.72, tilt: 0.40 },
    Miner:   { gravity: 760, gravRelief: 0.30, maxFall: 740, climbForce: 880,  climbTerm: -420, catch: 1.55, acc: 1050, speed: 210, fric: 430, revBoost: 2.1, overBleed: 0.80, tilt: 0.30 }
  };

  var lastTime = 0;
  var depthRecord = 0;
  var isMobile = !!window.sluiceTouchScreen || /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ||
    (navigator.maxTouchPoints > 0 && window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  var DPAD_SIZE, DPAD_CX, DPAD_CY, DPAD_BTN;

  /* ---- Day/night cycle (Stage 5a) ----
     timeOfDay ∈ [0, 1) drives the entire day/night system. Advanced each
     frame in loop() by dt / DAY_CYCLE_SECONDS, wraps modulo 1.
       t = 0     → midnight (sun at nadir, moon at zenith)
       t = 0.25  → sunrise  (sun on horizon, rising)
       t = 0.5   → noon     (sun at zenith)
       t = 0.75  → sunset   (sun on horizon, setting)
     Sun elevation: elev = (timeOfDay - 0.25) * 2π, then a dwell warp slows
     the sun through the horizon crossings (see computeSunElevation). So
     elev = 0 at sunrise (t=0.25), +π/2 at noon (t=0.5), π at sunset (t=0.75),
     -π/2 at midnight (t=0). sin(elev) is the sun's y-component; positive =
     above horizon.

     Default cycle is 60 seconds for Stage 5 testing. Will likely lengthen
     to 8-12 minutes for normal play once the scattering work settles. */
  var DAY_CYCLE_SECONDS = 480;  // v10.72 — 8 minute cycle
  // v10.68 — sun knobs locked to the values picked via the dev panel
  // before it was removed. Mie phase G stays at the original 0.758
  // default. Tweak in source if you want them different.
  var SUN = {
    paused:       false,
    fovY_deg:     88,
    pitch_deg:    16,
    altitude_deg: 48,
    azimuth_deg:  46,
    intensity:    26.5,
    discSize:     0.05,
    mieG:         0.758
  };

  // ---- Camera framing constants (used by both the camera update and the
  // sky shader / celestialPos so the "horizon" line stays consistent
  // regardless of player altitude). v10.64.
  // v11.27 — lower frac = rig sits higher on screen = more earth visible
  // below it. User wants less sky / more earth on the surface.
  var CAMERA_SURFACE_FRAC = 0.55;
  var CAMERA_DEEP_FRAC    = 0.44;
  // Day/night cycle boot values. Shared by the initializers below and init() so
  // a restart resets the cycle to the same time of day as a fresh boot.
  var TIME_OF_DAY_START = 0.617;  // Late afternoon, just over a minute before sunset.
  var MOON_PHASE_START  = 0.5;  // 0 = new, 0.5 = full; steps 1/8 each in-game day
  var timeOfDay = TIME_OF_DAY_START;
  var moonPhase = MOON_PHASE_START;
  // Dev boot lever (mirrors ?wmood= for weather): ?tod=0.78 boots the clock
  // at that time of day (0 midnight, 0.25 sunrise, 0.5 noon, 0.75 sunset)
  // and freezes the sun there (SUN.paused) — for sky/horizon screenshot
  // harnesses. init() re-reads timeOfDay from TIME_OF_DAY_START, so the
  // override also re-applies itself there via TOD_BOOT.
  var TOD_BOOT = -1;
  try {
    var todBootM = /[?&]tod=(0?\.\d+|[01])/.exec(location.search);
    if (todBootM) {
      TOD_BOOT = Math.min(0.999, Math.max(0, parseFloat(todBootM[1])));
      timeOfDay = TOD_BOOT;
      SUN.paused = true;
    }
  } catch (e) {}
  // Dwell warp — artificially slow the sun through sunrise/sunset so the
  // dramatic twilight lingers. The raw arc (t-0.25)*2π is reshaped by
  // arcW = arc - 0.5*A*sin(2*arc): the derivative 1 - A*cos(2*arc) drops to
  // (1-A) at the horizon crossings (arc = 0, π → sunrise, sunset) and rises to
  // (1+A) at noon/midnight, so the sun crawls near the horizon and hurries
  // overhead. The warp is 0 at the crossings, so crossing times and total day
  // length are unchanged; monotonic (no time reversal) for A < 1. Every sky
  // consumer routes through here, so the whole scene lingers in twilight
  // together. A = 0 restores the linear cycle.
  var SUN_DWELL = 0.65;
  function computeSunElevation(t) {
    var arc = (t - 0.25) * 2 * Math.PI;   // see header comment
    return arc - 0.5 * SUN_DWELL * Math.sin(2 * arc);
  }
  function computeSunY(t) {
    return Math.sin(computeSunElevation(t));
  }

  /* ---- Smoke: SPH-lite fallback sim STATE (Stam-style grid) ----
     We maintain a 2D grid of velocity (u,v) and density (d, s, T) fields
     covering a rectangular region of world space centered above the rig.
     The grid scrolls with the rig (origin snapped to integer cells; field
     arrays shift to match when the player crosses a cell boundary).

     Each frame, in order:
       1. update grid origin, shift fields if scrolled
       2. bake an obstacle mask from world tiles inside our footprint
       3. inject sources (diesel density at exhaust)
       4. add buoyancy (denser cells rise) + ambient damping
       5. vorticity confinement (re-amplifies small-scale curls)
       6. enforce solid-cell boundaries
       7. pressure project (Gauss-Seidel) → divergence-free velocity
       8. semi-Lagrangian advect velocity, then project again
       9. semi-Lagrangian advect density (D, S, T)
      10. exponential decay of density / temperature
      11. render: density → ImageData → offscreen canvas → drawImage

     The result is one continuous billowing volume — curls, vortex
     shedding, ceiling pooling all emerge from the math. */
  var FLUID_W, FLUID_H, FLUID_CELL;
  var FLUID_PRESSURE_ITERS;
  var FLUID_DENSITY_DECAY;
  var FLUID_TEMP_DECAY;
  var FLUID_BUOYANCY;
  var FLUID_VORT_EPS;
  var FLUID_AMBIENT_DAMP;
  var fluidU = null, fluidV = null, fluidU0 = null, fluidV0 = null;
  var fluidD = null, fluidD0 = null;            // diesel density (dark)
  var fluidS = null, fluidS0 = null;            // steam density (white)
  var fluidT = null;                            // temperature (warm tint)
  var fluidObst = null;                         // 1 = solid tile cell
  var fluidP = null, fluidDiv = null, fluidCurl = null;
  var fluidScratch = null;                      // shift/advect scratch
  var fluidImage = null;
  var fluidCanvas = null, fluidCtx = null;
  var fluidGridX = 0, fluidGridY = 0;
  var fluidShedPhase = 0;
  var fluidReady = false;
  var fluidPerfStress = 0;

  /* ---- Drill animation state ----
     The drill arm physically extends/retracts and points in the direction
     of drilling. `extension` is a 0..1 value that lerps toward target.
     `reach` is the distance from the cab pivot to the wheel axle or drum face.
     `stroke` holds one cut and the glide through its broken face. */
  var drillAnim = {
    angle: -0.065,                   // current arm angle (radians); pi/2 = down
    targetAngle: -0.065,
    extension: 0,                  // 0..1 how far arm is extended
    targetExtension: 0,
    stroke: null, reach: 7, omega: 0, facing: 0, withdraw: 0,
    shift: 0, dip: 0, pitch: 0, alignX: 0,
    coneSpin: 0,                   // accumulated rotation of cutter head (radians)
  };
