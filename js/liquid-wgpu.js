/* ============================================================
 * liquid-wgpu.js — WebGPU compute port of the APIC/MLS-MPM fluid
 * ------------------------------------------------------------
 * Goal: run the liquid solver that currently lives in
 * sluice.js (the `liquid*` APIC sim — P2G / grid /
 * G2P) as WebGPU compute shaders, with all particle state in
 * GPU storage buffers and zero CPU readback on the hot path.
 *
 * The CPU solver in sluice.js stays as-is and remains
 * the fallback for browsers without WebGPU (or if device init
 * fails) — exactly like the existing liquidGL -> 2d-canvas
 * fallback.
 *
 * Integration contract: the game holds one instance
 *   liquidWGPU = LiquidWGPU.create(opts)
 * and updateLiquids() / drawLiquids() delegate to it ONLY when
 * instance.simActive / instance.renderActive are true. Until the
 * port is complete those stay false, so the game runs the CPU
 * solver completely unchanged. create() never throws.
 *
 * Staged port — each stage keeps the game playable via the
 * CPU fallback; simActive/renderActive flip on at the end:
 *   Stage 0  done .. device init + fallback routing.
 *   Stage 1  done .. GPU storage buffers for particle state,
 *                    CPU->GPU upload, debug readback + a
 *                    round-trip self-test. Sim still on CPU.
 *   Stage 2  done .. GPU spatial grid: a parallel prefix-sum
 *                    count-sort (clearCells / countCells /
 *                    prefixSum / scatter) building cellStart +
 *                    sortedIdx for the later P2G/G2P walks.
 *                    Sim still on CPU.
 *   Stage 3  done .. P2G compute kernel: one thread per particle
 *                    splats mass / APIC momentum / oil-mass /
 *                    aeration into its 3x3 quadratic-B-spline
 *                    stencil. Fixed-point i32 atomics stand in
 *                    for the float atomics WGSL lacks. Sim still
 *                    on CPU.
 *   Stage 4  done .. grid pressure + grid update kernels. The
 *                    pressure kernel re-derives each awake
 *                    particle's 3x3 stencil, gathers density /
 *                    aeration, and scatters the weakly-
 *                    compressible pressure impulse into two new
 *                    fixed-point cellDVX/cellDVY accumulators.
 *                    The grid-update kernel resolves per-cell
 *                    velocity from momentum + pressure impulse
 *                    and adds (oil-lerped) gravity into the new
 *                    plain cellVelX/cellVelY buffers. Tile-
 *                    boundary bounce/friction + player/rocket/
 *                    explosion wakes are deferred. Sim still on
 *                    CPU.
 *   Stage 5  done .. G2P compute kernel — one thread per particle
 *                    GATHERs the resolved cell velocity over its
 *                    3x3 stencil, rebuilds the APIC affine matrix,
 *                    advances aeration, clamps the new position to
 *                    world bounds, and runs the sleep/wake
 *                    tracking. Terrain collision is deferred.
 *                    Completes the core MPM step (P2G -> pressure
 *                    -> grid -> G2P). Sim still on CPU.
 *   Stage 6  done .. GPU terrain collision — a port of the CPU
 *                    liquidMoveParticle. Each frame the game fills a
 *                    1-bit-per-tile solidity mask for the live-
 *                    particle tile bbox (via the fillTerrainSolid
 *                    hook); the module packs + uploads it. A collide
 *                    kernel runs after g2p: one thread per particle
 *                    samples the mask, and on a hit rolls the
 *                    particle back to its pre-step position, reflects
 *                    velocity and tries 8 nudge directions, then
 *                    clamps to world bounds. Terrain-only — the
 *                    dynamic miner-silhouette collision stays a
 *                    Stage-8 game-bridge concern. Sim still on CPU.
 *   Stage 7  done .. liquidWGPUCanvas + render-from-buffer. A new
 *                    <canvas> with a webgpu context (sibling of the
 *                    main game canvas, z-index 4 — replaces the CPU
 *                    renderer's liquidGLCanvas) plus an instanced
 *                    soft-disc render pipeline that reads buf.pos /
 *                    buf.aux / buf.flag straight as storage buffers
 *                    in the vertex shader — zero CPU readback. The
 *                    draw(view) method writes the camera to a render
 *                    uniform and runs one render pass.
 *   Stage 8  HERE .. flip simActive/renderActive on + bridge the
 *                    game-coupled layers. instance.update(dt) runs the
 *                    full GPU per-frame chain; the flags flip true once
 *                    every pipeline is built (and stay false / revert on
 *                    any WebGPU absence or runtime fault — the CPU solver
 *                    is the fallback). The public liquid API is bridged
 *                    by a per-frame upload + an async GPU->CPU readback
 *                    mirror, so addLiquidParticle / removeLiquidParticle /
 *                    liquidCount / world-gen presettle keep working. The
 *                    game-coupled forces — the player/rocket/explosion
 *                    grid wakes + the miner-silhouette collision — are
 *                    ported into the grid-update + collide kernels via a
 *                    GameParams uniform; oil suction stays the CPU hook
 *                    (it owns particle removal + oilGallons).
 *
 *   STABILITY (v24.169-186) — the giant-particle / runaway fix.
 *   The clamped weakly-compressible EOS is a limit-cycle oscillator far
 *   from rest; under hard stress (jetting at terrain, deep columns)
 *   particles collapse into over-dense knots it turns into a perpetual
 *   bounce engine ("infinite energetic mass / giants that never shrink").
 *   Velocity damping/viscosity only MASK it. The cure, layered:
 *     - LIQUID_DENS_CAP (v24.182, edit2): clamp the density the pressure
 *       kernel sees, so a knot's impulse is bounded (a jet knot hit dn 406
 *       = a ~2000 impulse; the cap is invisible to real water at <~4x rest).
 *     - WGSL_DECLUMP (v24.185): a per-substep PBD/FleX min-separation pass
 *       (runDeclump, after buildGrid) that pushes over-dense neighbours
 *       apart so the over-packing can't PERSIST. Gated to over-dense
 *       particles only; dormant on a calm pond. gm water.DECLUMP.
 *     - v24.186 TERRAIN CLAMP: the declump push is clamped per-axis at the
 *       leading edge against the collide kernel's terrainMask, so a
 *       wall-packed knot spreads ALONG the wall, never INTO it.
 *   See TUNING.md §2.10. The harness can't reproduce the dug-cavern
 *   runaway; efficacy is owner-verified via the dev X water overlay.
 *
 *   v15.0 — SPARSE ACTIVE-BLOCK GRID (the big-grid perf rewrite).
 *   Every cell-space pass used to run over the whole particle-bbox grid
 *   (up to 2^21 cells) every sub-step; the whole grid pipeline is now
 *   GPU-driven sparse: 16x16-cell blocks, a bitmap marked from the
 *   particle stencils, a single-workgroup compaction that writes the
 *   indirect-dispatch args, every cell kernel dispatched indirectly over
 *   ACTIVE blocks only, all per-sub-step full-grid clears replaced by a
 *   global-zero invariant + a tiny indirect end-of-sub-step clear, and
 *   the cellStart->cellCursor full-grid copy retired. Zero CPU readback;
 *   cost scales with wet area instead of bounding-box area. The dense
 *   chain is kept behind the live water.SPARSE lever (A/B + fallback for
 *   devices under 10 storage buffers/stage). See the v15.0 banner above
 *   BLOCK_W for the invariant details.
 *
 * The GPU path is now LIVE when WebGPU is available.
 * ============================================================ */
// A second physical world needs independent timing, tunables, shaders and
// buffers. The valley and small apparatus both run this exact engine.
window.LiquidWGPU = (function liquidEngine(compact) {
  'use strict';

  var STAGE = 8;

  /* ---- Stage 4 — fluid-feel constants --------------------------------
   * Mirror the CPU liquid tunables in sluice.js the pressure +
   * grid-update kernels read. Kept here as plain JS numbers so the
   * Stage-4 CPU reference and the WGSL template (which interpolates the
   * literals) draw from one source. Values must track the CPU side; if
   * they drift, the self-test diff catches it.
   * -------------------------------------------------------------------- */
  // Fine dry snow, material 5 in the existing MLS-MPM solver. Close-packed
  // micrograins, soft compression, frictional slip and little rebound.
  // edit2: js/liquid-wgpu.js (GPU kernels and f32 self-test reference).
  var LIQUID_SNOW_DENSITY = 3.2;
  var LIQUID_SNOW_DIAMETER = 1.8;
  var LIQUID_SNOW_STIFF = 1.25;
  var LIQUID_SNOW_SHEAR = 32;
  var LIQUID_SNOW_DRAG = 8;
  var LIQUID_SNOW_FRICTION = 180;
  var LIQUID_SNOW_BOUNCE = 0.025;
  var LIQUID_PDELTA            = 0.5;
  var LIQUID_DENSITY           = 1 / (LIQUID_PDELTA * LIQUID_PDELTA);  // 4
  // v24.182 — density blow-up cap (edit2 sluice 010-constants). Clamps the
  // gathered density the pressure kernel sees so a collapsed knot can't reach
  // dn=406 and become a perpetual bounce engine. 6x rest is far above any real
  // water (calm ~1.6, stressed field ~2.3) but well below the runaway. Baked as
  // a literal into the WGSL pressure kernel + both fr() references below.
  var LIQUID_DENS_CAP          = 6 * LIQUID_DENSITY;  // = 24
  // v24.185 — MIN-SEPARATION (anti-clump), the general "particles can't get
  // stuck over-pressured" fix. A particle can never pack tighter than DECLUMP_DMIN
  // world px: over-dense particles (a knot) are pushed apart from over-close
  // neighbours each substep (Jacobi positional separation via the count-sort
  // grid), so an over-pressured knot physically can't form or persist, no matter
  // how it got over-pressured (jet, terrain, anything). The full stencil runs
  // only above DECLUMP_OVERDENSE; a one-bucket check also releases exact
  // coincident stacks below that gate. Bucket walks are bounded. edit2
  // sluice 010-constants (CPU fallback).
  var LIQUID_DECLUMP_ON        = 1;                    // master on/off (gm water.DECLUMP; skips the dispatch when 0)
  var LIQUID_DECLUMP_DMIN      = 1.1;                  // world px (rest spacing PDELTA*CELL = 1.25)
  var LIQUID_DECLUMP_STRENGTH  = 0.4;                  // 0..1 positional relaxation / substep
  var LIQUID_DECLUMP_OVERDENSE = 1.6 * LIQUID_DENSITY; // only de-clump above ~dn 1.6
  var LIQUID_GRAVITY = 250;
  var LIQUID_OIL_GRAVITY       = 600;
  var LIQUID_PRESSURE_STIFF    = 5;     // v24.10 — saharan's exact EOS stiffness (his is `(d/4-1)*5`). v24.8's 20 splashed; REVERTED. Deep-water "popcorn" is fixed by SUBSTEPPING (below), not stiffness. edit² with 010-constants.js.
  var LIQUID_OIL_PRESSURE_STIFF = 2.5;
  // Substepping (v24.10) — the deep-water fix, ported from saharan's Water demo.
  // Equilibrium column compression scales as stepDt² (gravity is dt²-scaled but
  // the pressure scatter is per-step / dt=1, so at the full frame dt a deep
  // column over-compresses ~25× and detonates into "popcorn"). Running the
  // kernel chain N small substeps per frame shrinks stepDt → compression drops
  // ∝ stepDt² while the real fall speed (ΔV/frame = GRAVITY·dt) is unchanged.
  // N = clamp(ceil(dt / LIQUID_SUBSTEP_DT), 1, LIQUID_MAX_SUBSTEPS). edit² with 010-constants.js.
  var LIQUID_SUBSTEP_DT        = 1 / 120;
  var LIQUID_MAX_SUBSTEPS      = 5;
  // v24.124 FIXED-QUANTUM SUBSTEPPING — see the rationale at the
  // 010-constants twin: the old ceil-split put 60/120 Hz exactly on a
  // substep-count boundary, so frame jitter swung stepDt (rest compression
  // ∝ stepDt²) and pumped body-wide pressure pops on 120 Hz machines.
  // Advance in exact LIQUID_SUBSTEP_DT quanta instead, banking the
  // remainder; stepDt is then a true constant. Live toggle via
  // setSimParam('FIXED_STEP') (gm lever water.FIXED_STEP; 0 = legacy).
  var LIQUID_FIXED_STEP = 1;
  var liquidStepAcc = 0;                // banked sub-quantum remainder, SIM seconds
  // v25.29 — WATER TIMESCALE (the slo-mo fix; full rationale at the
  // 010-constants twin). runFrame banks dt x TIMESCALE into the accumulator:
  // more 1/120 substeps per wall second, per-substep physics untouched (the
  // identical trajectory, fast-forwarded, so the v24.169 calm survives).
  // v26.53.1 retains the requested 42 percent "fluid" landing rate:
  // 1.55 x (1 - 0.55 x 0.58³) = 1.383667. Wall-clock effective gravity
  // is about 479 px/s². Live via setSimParam('TIMESCALE') (gm
  // water.TIMESCALE). 1 = the old slo-mo.
  var LIQUID_TIMESCALE = 1.38366702;
  var LIQUID_AERATION_BLUR     = 0.01;
  var LIQUID_AERATION_DAMP     = 0.988;
  var LIQUID_OIL_AERATION_BLUR = 0.008;
  var LIQUID_OIL_AERATION_DAMP = 0.988;

  /* ---- Stage 4b — grid-boundary constants (v14.3) --------------------
   * The CPU liquidUpdateGrid ends with a tile-boundary reflection +
   * floor/wall friction pass on the resolved cell velocity — the drag
   * its own comment credits with stopping the "shoot-along-the-surface"
   * jet pressure scatter creates on flat floors. The v14.0 port shipped
   * gridUpdate without it; v14.3 ports it as the gridBoundary kernel.
   * These mirror the CPU literals it reads.
   * -------------------------------------------------------------------- */
  var LIQUID_WALL_BOUNCE_IN       = 0.075;
  var LIQUID_WALL_BOUNCE_EDGE     = 0.095;
  var LIQUID_FLOOR_FRICTION       = 0.97;    // v25.44 honey fix — edit² 010-constants (per-substep; was 0.92)
  var LIQUID_WALL_FRICTION        = 0.985;   // v25.44 honey fix — edit² 010-constants (per-substep; was 0.97)
  var LIQUID_LIP_FRICTION         = 0.999;   // v25.45 ledge-lip spill — edit² 010-constants (feel.w lane)
  var LIQUID_OIL_WALL_BOUNCE_IN   = 0.05;
  var LIQUID_OIL_WALL_BOUNCE_EDGE = 0.06;
  var LIQUID_OIL_FLOOR_FRICTION   = 0.89;
  var LIQUID_OIL_WALL_FRICTION    = 0.94;

  /* ---- Stage 5 — G2P feel constants ----------------------------------
   * The grid->particle gather kernel reads these. As with the Stage-4
   * block they mirror the CPU liquid tunables in sluice.js and
   * are interpolated as literals into the WGSL G2P kernel; the self-test
   * diff catches any drift from the CPU side.
   * -------------------------------------------------------------------- */
  var LIQUID_DAMPING               = 1.0;    // v26.55: settled target neutralized to the live value (was 0.992); the calm ramp enables only the rest brake. edit2 with 010-constants.js.
  var LIQUID_OIL_DAMPING           = 0.97;
  var LIQUID_WATER_MOTION_SCALE    = 1.0;    // v26.55: neutralized (was 0.97); full APIC at any calm
  var LIQUID_INV_DENSITY           = 1 / LIQUID_DENSITY;   // 0.25
  var LIQUID_AERATION_THRESHOLD     = 0.55;
  var LIQUID_OIL_AERATION_THRESHOLD = 0.5;
  var LIQUID_AERATION_COEFF         = 10.0;
  var LIQUID_OIL_AERATION_COEFF     = 10.0;

  /* ---- v25.56 BATHHOUSE B1: water temperature (docs/game/BATHHOUSE_PLAN.md)
   * Heat is stored per particle as "heat above ambient" in flag bits 24:31
   * (raw 0..255 = T 0..2, floor-encoded so decay always reaches 0). Every
   * kernel term MULTIPLIES by the heat, so with BATH_ON = 0 (or all-zero
   * heat, which is the boot state) every pass is byte-identical to v25.55
   * and the boot self-tests hold unchanged (plan decision B-D1). The cell
   * field (cellHeat) lives in the PRESSURE layout: splat in gridPressure,
   * mass-normalize in heatNormalize, gather + advance + buoyancy in G2P.
   * Levers flow live through setSimParam('BATH_*'). */
  var LIQUID_BATH_ON       = 0;     // 0/1 master gate; the game flips it (ENABLE_BATH)
  var LIQUID_BATH_EXCHANGE = 0.03;  // per-substep particle<->field relax: small (heat RIDES parcels, v25.94) but enough to feather the interface a particle-cluster wide (v25.95)
  var LIQUID_BATH_COOL     = 0.09;  // 1/s heat decay: surface water cools and SINKS at the walls, closing the circulation loop
  var LIQUID_BATH_BUOY     = 260;   // px/s^2 upward at T=1 (gravity is 600 down)
  var LIQUID_BATH_SRC_X0   = 0;     // heat-source rect, world px (ONE rect in v1;
  var LIQUID_BATH_SRC_Y0   = 0;     // B2 grows this into a proper source list)
  var LIQUID_BATH_SRC_X1   = 0;
  var LIQUID_BATH_SRC_Y1   = 0;
  var LIQUID_BATH_SRC_T    = 1.4;   // source target temperature (T units, cap 2)
  var LIQUID_BATH_SRC_RATE = 0.03;  // per-substep relax toward SRC_T inside the rect
  /* v25.57 BATH B1: the heat TINT (a B4-preview pulled forward so B1 is
   * actually visible for the feel-check). Hot water lerps toward this warm
   * hot-spring colour by its temperature x strength. Rides the surface
   * field's free alpha channel, so it is a byte-for-byte no-op with the
   * bath off (heat bits are 0 -> field alpha 0 -> zero tint). Live via
   * setRenderParam('BATH_TINT_*'). Deliberately a HINT, not a highlighter;
   * the final look is a taste call for the owner (dial STR, or 0 to kill). */
  var LIQUID_BATH_TINT_R   = 0.95;
  var LIQUID_BATH_TINT_G   = 0.45;
  var LIQUID_BATH_TINT_B   = 0.30;
  var LIQUID_BATH_TINT_STR = 0.55;  // max fraction toward the tint at T=1 (0 = off)
  var LIQUID_SLEEP_FRAMES   = 45;       // consecutive low-KE frames before sleeping (v24.112: 60 -> 45)
  var LIQUID_SLEEP_VSQ      = 9.0;      // px/s squared — sleep below this (v24.112: 1.0 -> 9.0, |v| < 3 px/s;
                                        // at 1.0 a settled pond's surface simmer kept every particle awake
                                        // FOREVER — measured awake=9877 flatlined over 45 s)
  var LIQUID_WAKE_CELL_VSQ  = 0.007;    // cell-units^2 — wake if a stencil cell exceeds
                                        // (v24.112: 0.0005 -> 0.002 ~27 px/s; v24.125: -> 0.007 ~53 px/s.
                                        // Measured: an energized pond's ambient ripple peaks 40-90 px/s,
                                        // so at 27 the soup re-woke sleepers forever; at 53 sleep
                                        // ratchets up. Real disturbances are hundreds of px/s and the
                                        // dig wake is explicit. edit2 sluice.js 020-state.)
  // v24.112 rest brake: extra per-substep velocity damping applied ONLY
  // below a low speed threshold. The weakly-compressible pressure cycle
  // keeps a standing pond churning at a measured mean ~20 px/s (spikes to
  // ~300) forever; plain damping (0.992) never beats it, so nothing ever
  // passed the sleep gate. The brake decays that noise floor to true rest
  // while leaving real flows above the threshold untouched. edit2 twins in
  // sluice.js 020-state (CPU fallback reads those).
  var LIQUID_REST_BRAKE_VSQ = 625.0;    // px/s squared — gentle brake below |v| = 25 px/s
  var LIQUID_REST_BRAKE     = 0.92;     // gentle multiplier per substep (splash tails stay natural)
  // Second, HARD stage: the cancellation residue re-pumps ~1 px/s each
  // substep, so a gentle brake alone plateaus ~12 px/s (measured). Below
  // 10 px/s the motion is pure dregs; brake hard enough that the pump
  // cannot sustain it (equilibrium lands under the 3 px/s sleep gate).
  var LIQUID_REST_BRAKE_HARD_VSQ = 100.0;  // px/s squared — hard brake below |v| = 10 px/s
  var LIQUID_REST_BRAKE_HARD     = 0.75;   // hard multiplier per substep
  // v24.145 WATER STATE MACHINE (game-side liquidStateTick, sluice 070):
  // calm 0 = stimulated/lively, 1 = settling/settled. Rides SimParams
  // g2pB.w (the old _pad lane) and scales BOTH brake factors toward 1, so
  // stimulated water flows undamped and only settling water is ground to
  // rest. The game fround-quantizes before setSimParam('CALM'), keeping
  // this f64 mirror == the f32 uniform lane (the stage-5 reference's math
  // stays in lockstep with the kernel). Default 1 = the exact v24.112
  // brake at boot, so the numbered self-tests are byte-identical.
  var LIQUID_CALM = 1;
  // Awake particles moving faster than this (px/s squared) are tallied by
  // applyReadback into instance.fastCount — the state machine's "still
  // really flowing" signal. Measurement only, no sim effect.
  var LIQUID_FAST_VSQ = 576.0;
  // v24.115 GRID VISCOSITY: per substep, blend each massy cell's resolved
  // velocity toward the average of its massy 4-neighbours (momentum
  // diffusion). The clamped weakly-compressible EOS is a LIMIT-CYCLE
  // oscillator at rest (gravity compresses, pressure over-corrects, the
  // p>=0 clamp removes the restoring half-cycle), so a settled pond
  // breathes standing waves forever that no per-particle damping can beat;
  // anti-phase neighbour velocities cancel under this blend while uniform
  // flow passes through untouched. Lives in SimParams coll.z (live via
  // setSimParam('GRID_VISC') / the gm water lever). edit2: 010-constants.
  var LIQUID_GRID_VISC = 0.02;  // v26.55: settled target = the live base floor (was 0.45); the calm ramp no longer thickens rest, it only scales the rest brake
  // v26.53 — TWO-SCALE QUIET FILTER. The grid stage removes local neighbour
  // disagreement, now including one-cell-thick sheets (two cardinal
  // neighbours). The particle stage adds a separate smooth low-speed tail
  // brake to body-supported water. The brake is zero at impact/splash speed
  // and is density-gated away from airborne spray. This gives the host a real
  // calm-to-lively range without changing the material clock or render size.
  // Module defaults remain zero so boot references stay exact; shipping hosts
  // push live values after the self-tests.
  var LIQUID_QUIET_VISC    = 0;
  var LIQUID_QUIET_SPEED   = 34;   // px/s: filter fully gone by this cell speed
  var LIQUID_QUIET_SHEAR   = 11;   // px/s: filter fully gone by this neighbour delta
  var LIQUID_QUIET_DRAG    = 0;    // per-substep low-speed body-water tail brake
  // v26.54: EDDY DISSIPATION (the inverse of the quiet shear gate). The
  // quiet blend above deliberately dies where neighbour disagreement
  // exceeds its gate, which left energetic disorder (boiling shallow
  // films, standing swirl in big bodies, a bore's leading edge) undamped
  // forever in the 15-100 px/s window between the quiet ceiling and the
  // burst-damp floor. This grid blend GROWS with local disagreement (a
  // Smagorinsky-flavoured gradient proxy standing in for the missing
  // turbulent cascade), so churn bleeds fastest where it is most
  // disordered, while coherent translation at any speed (free fall, a
  // pour, a dam-break front) has near-zero disagreement and passes
  // untouched. Module defaults stay 0 so the boot self-tests are
  // byte-identical; shipping hosts push live values afterward (game:
  // 020-state twins via liquidStateTick; toy: applyWaterFeel).
  var LIQUID_TURB_VISC     = 0;    // eddy exchange rate per substep (0 = off)
  var LIQUID_TURB_REF      = 140;  // px/s pair disagreement where the gate saturates
  // v26.55: EOS knee hinge width in density-ratio units (0 = the exact
  // legacy hard knee). Kills the free-surface rectifier pump behind the
  // eternal shallow-film fizz; see the WGSL gridPressure block.
  var LIQUID_KNEE_W        = 0;
  // (v26.67: the v26.61 temporal pressure filter, a MEASURED dead end
  // that shipped permanently disabled, is deleted outright: kernel,
  // prevDV buffer, lane 46, lever, and host pushes. The lesson stays in
  // TUNING.md v26.61: temporal tampering with the pressure impulse
  // de-tunes the EOS's self-regulation in BOTH directions.)
  // v26.61: minimum strength of the boundary layer's VERTICAL grip,
  // independent of the liveliness blend (see the gridBoundary comment).
  var LIQUID_REACH_VY      = 0;   // module default 0 = exact v26.60 behaviour; hosts push 1
  // v26.63: PER-CELL CALM FIELD. Measured on two far-apart basins: with
  // one global calm scalar, agitating pool B doubled resting pool A's
  // motion (4.65 -> 9.9 px/s) because releasing the world-wide grip let
  // A's suppressed breathing resurface. In field mode each cell's calm
  // falls when ITS water moves fast (over 24 px/s, tau ~0.3 s) and rises
  // as it stills (tau ~2.6 s); the rest brake and the boundary layer's
  // lateral grip read the LOCAL value, and the pushed CALM lane becomes
  // a pure strength scale. 0 = the exact legacy global-scalar behaviour
  // (boot self-tests byte-identical).
  var LIQUID_CALM_LOCAL    = 0;
  // v26.64: the lateral reach's lively floor in local mode (sp.local.y):
  // open or agitated cells blend from this floor up to the full pushed
  // strength by their LOCAL calm.
  var LIQUID_REACH_FLOOR   = 0;

  // v26.54: graded bottom boundary layer strength (0 = off). The floor's
  // grip reaches up to three cells above the touching row at a
  // height-decaying fraction of LIQUID_FLOOR_FRICTION, which is what
  // stops a shallow bore that used to skate over its own gripped bottom
  // row. See the gridBoundary kernel comment.
  var LIQUID_FLOOR_REACH   = 0;
  // v24.120 WATER DEBUG KIT — live diagnostic bitmask from the game's gm
  // 'water' levers (edit2 twins in sluice.js 020-state). Rides to the
  // kernels in SimParams coll.w, so flipping a lever needs NO recompile:
  //   bit 1 = NO_SLEEP (never set the sleep bit; force-wake sleepers at
  //           the G2P gate instead of scanning)
  //   bit 2 = NO_BRAKE (skip the v24.112 two-stage rest brake)
  // 0 = shipping behaviour; the boot self-tests run at 0, so their diffs
  // do not move. Set via setSimParam('DBG_FLAGS', mask).
  var LIQUID_DBG_FLAGS = 0;
  // v24.173 OLD-FAITHFUL FIX — speed-gated burst damp + hard velocity clamp.
  // Saharan-raw conserves energy, so a stir over-compresses pockets, the
  // clamped EOS ejects them hard, and the energy never leaves = the owner's
  // "huge crazy particles / infinite explosion fest". MAX_VEL caps the speed
  // (CFL backstop, bounds the runaway); BURST_DAMP bleeds energy from FAST
  // water only (ramped GATE_LO->GATE_HI) so a disturbance settles while
  // resting water (below GATE_LO) is untouched (no rest-baseline creep). The
  // G2P kernel reads these LIVE from SimParams g2pC (lanes 28-31), so the gm
  // levers retune with no recompile. edit2 twins in sluice.js 020-state (the
  // CPU fallback reads those); the fr() reference below reads these.
  var LIQUID_MAX_VEL        = 600.0;   // px/s — hard per-particle speed cap (0 = off)
  var LIQUID_BURST_DAMP     = 0.985;   // per-substep factor for FULLY-fast water (1.0 = off)
  // v25.41 — the shallow-popcorn root fix (rationale at the 010-constants
  // twins). PRESSURE_MAX_DV is the fix: a per-substep cap (px/s) on the
  // velocity change a grid cell may receive from the pressure impulse —
  // the one-substep 50-200 px/s spike off a density blip IS the pop.
  // AIR_DRAG decelerates separated droplets (densityRatio < 0.55) so any
  // residue arcs down. COHESION (detachment surface tension) is KEPT AT 0:
  // both a flat negative floor AND a dn<0.7-gated pull were measured
  // EXPLOSIVE (the skin is permanently under-dense; attraction there pumps
  // the surface limit cycle to the speed cap). Uniform lanes sp.feel.xyz;
  // 0 / 1 / 0 = old physics.
  var LIQUID_COHESION        = 0;
  var LIQUID_AIR_DRAG        = 0.993;
  var LIQUID_PRESSURE_MAX_DV = 10;
  var LIQUID_BURST_GATE_LO  = 100.0;   // px/s — burst damp starts (above rested ambient peak)
  var LIQUID_BURST_GATE_HI  = 300.0;   // px/s — burst damp reaches full BURST_DAMP

  /* ---- Grid sizing constants ----------------------------------------
   * The count-sort builds a uniform grid over the live particles each
   * frame. Cells use the same LIQUID_CELL = 2.5 world-px pitch as the
   * CPU particle grid, so the GPU grid and the CPU grid agree cell for
   * cell. The cell buffers are allocated once at a fixed maximum
   * (GRID_MAX_CELLS); each frame only the gridW*gridH prefix of them is
   * touched. The cap is 2^21 cells: the whole-world particle set
   * (surface ponds + scattered world water) spans a wide cell-space
   * bounding box — measured ~1.1M cells on a default world — so 2^20
   * is too tight and would clamp. 2^21 clears it with headroom for
   * ~25 MB of cell buffers; true active-region capping (a tight box
   * around just the live sim region) arrives with the later sim
   * stages and will shrink this dramatically.
   * ------------------------------------------------------------------- */
  var LIQUID_CELL_DEFAULT = 2.5;

  /* ---- Stage 6 — terrain collision constants -------------------------
   * The collide kernel ports the CPU liquidMoveParticle. Its probe radius
   * and the per-fluid bounce factors mirror the literals at the top of
   * that function (r = LIQUID_CELL * LIQUID_PDELTA * 0.85; bounce 0.05 oil
   * / 0.18 water). Interpolated into the WGSL collide kernel; if the CPU
   * literals drift, the Stage-6 self-test diff catches it.
   * MUST come after LIQUID_CELL_DEFAULT — it is computed from it, and `var`
   * hoisting would otherwise make this NaN (NaN poisons both the WGSL
   * COLLIDE_RADIUS literal and the CPU reference's probe radius).
   * -------------------------------------------------------------------- */
  var LIQUID_COLLIDE_RADIUS   = LIQUID_CELL_DEFAULT * 0.5 * 0.85;  // world px
  var LIQUID_BOUNCE_WATER     = 0.18;
  var LIQUID_BOUNCE_OIL       = 0.05;

  /* ---- Stage 7 — render constants ------------------------------------
   * Mirror the CPU liquid-renderer colours/sizes in sluice.js
   * (LIQUID_WATER_R/G/B, LIQUID_WATER_FOAM_R/G/B, LIQUID_OIL_R/G/B, the
   * per-fluid particle sizes + alphas). The WGSL render shaders
   * interpolate these as literals so the WebGPU renderer matches the
   * existing liquidGLCanvas output pixel-for-pixel. Must come after
   * LIQUID_CELL_DEFAULT — the point-size base is computed from it (var
   * hoisting would otherwise make LIQUID_RENDER_SIZE_BASE NaN).
   * -------------------------------------------------------------------- */
  // v24.152 — saharan-reference palette twins (edit2 sluice 010): dark
  // base, light-BLUE turbulence tint, foam never white.
  var LIQUID_WATER_R = 0.165, LIQUID_WATER_G = 0.420, LIQUID_WATER_B = 0.780;
  var LIQUID_WATER_FOAM_R = 0.620, LIQUID_WATER_FOAM_G = 0.840, LIQUID_WATER_FOAM_B = 0.980;
  var LIQUID_WATER_ALPHA = 0.82;
  var LIQUID_OIL_R = 0.051, LIQUID_OIL_G = 0.039, LIQUID_OIL_B = 0.020;
  var LIQUID_OIL_ALPHA = 0.920;
  var LIQUID_WATER_PARTICLE_SIZE = 1.8;   // v24.155 — restored, edit2 sluice 010 (1.15 starved the body field)
  var LIQUID_OIL_PARTICLE_SIZE   = 2.5;
  // Shared point-diameter base — LIQUID_CELL * LIQUID_PDELTA * 0.85 * 2,
  // exactly the `sizeBase` the CPU drawLiquidsWebGL computes (before the
  // per-fluid LIQUID_*_PARTICLE_SIZE multiplier and the density scale).
  var LIQUID_RENDER_SIZE_BASE = LIQUID_CELL_DEFAULT * LIQUID_PDELTA * 0.85 * 2;
  // v24.113 — SURFACE RENDER (WebGPU only): instead of drawing each
  // particle as a visible soft disc, splat all particles into an offscreen
  // density FIELD and composite it through a smoothstep threshold, so
  // water reads as one continuous body with a clean surface line (and the
  // per-particle micro-motion stops being visible as "boiling balls").
  // Live-tunable via setRenderParam / the gm 'water' group; SURFACE_RENDER
  // 0 falls back to the legacy per-particle discs.
  var LIQUID_SURFACE_RENDER  = 1;     // 1 = field+threshold compositing, 0 = legacy discs
  var LIQUID_SURFACE_THRESH  = 1.8;   // v24.162 — raised from 0.85: a lone particle's metaball peak is ~1.0, so THRESH-SOFT=1.0 makes single particles invisible while bodies (field >> 1) stay solid. edit2 sluice 010
  var LIQUID_SURFACE_SOFT    = 0.8;   // v24.162 — was 0.35 (lower edge = one-particle peak)
  var LIQUID_SURFACE_RSCALE  = 0.9;   // v26.17 honest footprint: body support spans ~2 rest spacings, not a 10px halo
  // v26.57: GAP BRIDGE + CONTACT WETTING (composite render only, no sim
  // effect). A shallow sheet lives at the visibility threshold, so its
  // shimmer opens sub-threshold tears between particles and the field's
  // lower tail dies a few pixels above a floor (a flickering dark seam at
  // the contact line). For nearly-covered pixels the edge test now uses
  // an effective field boosted by the strongest of eight neighbour taps;
  // a tap landing inside solid terrain samples its reflection instead
  // (a Neumann mirror), which extends the field down to the floor exactly
  // where water rests on it. A gate zeroes the boost where the field is
  // near zero, so silhouettes do not swell and real spray stays separate.
  // Strength 0 restores the exact old edge. gm water.SURF_BRIDGE.
  var LIQUID_SURF_BRIDGE     = 0.9;   // boost strength (0 = off)
  var LIQUID_SURF_BRIDGE_R   = 3;     // tap radius, device px
  var LIQUID_DROPLETS        = 1;     // v25.32 — visible-droplet pass for low-support particles
                                      // (strays/spray render as small drops instead of nothing;
                                      // the fat-disc bug is impossible: droplet size is fixed,
                                      // never density-scaled). edit² with 010-constants.js.
  // v24.160 — PARTICLE PROOF overlay. 1 = draw every particle as its own
  // tiny hard dot (fixed size, NO density scaling, NO threshold merge),
  // coloured by a per-index hash, ON TOP of the normal water. The owner's
  // diagnostic: is a "giant particle" one particle rendered huge, or many
  // particles merged into a circle by the metaball composite? With this on,
  // a single particle = one lone dot; a cluster = the circle fills with a
  // speckle of many differently-coloured dots. gm water.DBG_PARTICLES.
  var LIQUID_DBG_PARTICLES   = 0;

  /* ---- Stage 8 — game-coupled-force constants ------------------------
   * Grid wake and particle collision consume the same transformed outline
   * supplied by the game. Only the eject force and terrain player-box sizes
   * remain duplicated constants. Standalone fixtures use the inset local
   * outline below. The wake uniform also carries bounded rocket nozzles,
   * explosions and deforming guest rings.
   * -------------------------------------------------------------------- */
  var LIQUID_PLAYER_EJECT = 720;
  var LIQUID_PLAYER_W = 22, LIQUID_PLAYER_H = 26;
  var GS_MAX_NOZZLES = 4;            // rocket-plume nozzle cap (game uses 2)
  var GS_MAX_EXPLOSIONS = 8;         // explosion-wake cap per frame
  var GS_MAX_GUESTS = 8;             // v26.04 — bath-guest moving boundaries
                                     // v26.09 — 3 -> 8: the physics-toy page
                                     // registers every wet slime as a moving
                                     // boundary; the banya still registers <= 3.
                                     // Layout below is DERIVED from these
                                     // constants (no magic lane numbers), so
                                     // this is the only line to touch.
  // GameParams guest-lane layout, derived (v26.09): 15 legacy vec4 lanes
  // (player/rocket/counts/nozzles/explosions = f32 lanes 0..59), then 2 meta
  // vec4 per guest, then GS_RING ring vec4 per guest, then the rig outline.
  // writeGameParams and
  // the buffer allocation read these; the WGSL struct interpolates the same
  // constants, so JS and GPU can never disagree on the layout.
  var GS_META_BASE = 60;             // f32 lane where guest meta begins
  var GS_RING = 20;                  // v26.05 — ring vertices per guest (the
                                     // EXACT deforming silhouette, resampled
                                     // from the jello boundary each frame)
  var GS_RING_BASE = GS_META_BASE + GS_MAX_GUESTS * 8;               // rings start after the meta
  var GS_RIG_BASE = GS_RING_BASE + GS_MAX_GUESTS * GS_RING * 4;
  var GS_RIG_POINTS = 16;
  // Motion and wind precede the wave clocks and the 96 first-hit
  // distances sampled by Sluice at the instant rock opens.
  var GS_MOTION = GS_RIG_BASE + 8 + GS_RIG_POINTS * 4;
  var GS_WIND = GS_MOTION + 4;
  var GS_WAVE_BASE = GS_WIND + 4;
  var GS_RAYS = 96;
  var GS_RAY_BASE = GS_WAVE_BASE + GS_MAX_EXPLOSIONS * 4;
  var GS_PARAM_LANES = GS_RAY_BASE + GS_MAX_EXPLOSIONS * GS_RAYS;
  // Standalone solver fixtures can supply a player without the game's hull.
  // This inset reference mirrors 069-rig-hull.js; live play uploads its fully
  // transformed outline, including facing, squash, bank and suspension.
  var DEFAULT_RIG_HULL = [7.46,8.85,8.4,8.07,9.4,7.31,10.6,6.65,12.25,6.04,13.48,5.76,14.4,6.06,14.81,6.79,15.19,7.74,15.46,8.81,18.21,24.15,3.79,24.15];
  // v26.13 — one immutable GameParams uniform per fixed water substep.
  // A single buffer cannot be rewritten between command buffers that are
  // batched into one queue.submit: every pass would see the final write.
  // Five tiny buffers let each pass bind its own interpolated guest pose.
  // One slot per step a frame may take: five unless the host asks for more.
  // The game asks for enough to keep real time down to 7 frames a second.
  var GS_FRAME_SLOTS = LIQUID_MAX_SUBSTEPS;
  function frameSlots(instance) { return instance.gameParamsBufs ? instance.gameParamsBufs.length : instance.frameSteps || GS_FRAME_SLOTS; }

  // Sluice phones use a smaller camera domain. All WGSL offsets and
  // scratch buffers derive from this limit. Halving the grid saves 60 MiB
  // without changing particle density or the capacity of a saved game.
  // Other games sharing this module retain the full desktop grid.
  var touchGrid = typeof window !== 'undefined' && window.sluiceTouchScreen === true;
  var GRID_MAX_CELLS = 1 << (compact ? 17 : touchGrid ? 20 : 21);
  var WG = 256;                       // compute workgroup size
  var SCAN_BLOCKS = (GRID_MAX_CELLS + WG - 1) / WG | 0;  // 8192 prefix-sum blocks

  /* ---- v15.0 — SPARSE ACTIVE-BLOCK GRID -------------------------------
   * The pre-v15 pipeline ran EVERY cell-space kernel (clears, the count-
   * sort scan, gridUpdate, gridBoundary) plus a cellStart->cellCursor
   * buffer copy over the whole particle-bbox grid, every sub-step. Cost
   * scaled with the BOUNDING BOX (up to GRID_MAX_CELLS = 2^21 cells), not
   * with the water: two small ponds far apart paid for every empty cell
   * between them (~124 ms/frame measured on a mobile Mali).
   *
   * v15.0 makes the grid sparse and fully GPU-driven:
   *   - the grid is tiled into 16x16-cell BLOCKS (256 cells = exactly one
   *     workgroup; gridW/gridH are padded to multiples of 16).
   *   - the count kernel additionally marks, in a 1 KB bitmap, every block
   *     the particle's 3x3 splat stencil overlaps.
   *   - one single-workgroup kernel compacts the bitmap into a dense
   *     active-block list (deterministic, blockId order) and writes the
   *     block count into an INDIRECT-dispatch args buffer. The CPU never
   *     reads the count back — zero sync points.
   *   - every cell-space kernel is dispatched INDIRECTLY over the active
   *     list: one workgroup per active block, lane i -> cell (i%16, i/16)
   *     of the block. Cost is now proportional to wet area.
   *   - the per-sub-step full-grid CLEARS are gone entirely, replaced by
   *     a global-zero invariant: all cell buffers are zero outside the
   *     running sub-step (kernels only ever write inside active blocks; a
   *     tiny indirect clear re-zeroes those blocks at sub-step end; seeds
   *     and harness runs re-establish the invariant with clearBuffer).
   *     Reads that reach one cell past a stencil into an inactive block
   *     (the gridUpdate viscosity gather) therefore see true zeros, so
   *     the sparse chain is bit-equivalent to the dense one.
   *   - the cellStart->cellCursor copy is gone (the sparse scan-add pass
   *     writes both).
   * The dense pipelines are kept and the live lever water.SPARSE (via
   * setSimParam('SPARSE', 0/1)) switches paths per-frame — the shipping
   * default is sparse; dense is the A/B baseline + automatic fallback if
   * the sparse pipelines cannot build (needs 10 storage buffers/stage;
   * the dense chain already needs 9).
   * -------------------------------------------------------------------- */
  var BLOCK_W = 16;                                   // cells per block side
  var BLOCK_CELLS = BLOCK_W * BLOCK_W;                // 256 — one workgroup
  var BLOCK_MAX = GRID_MAX_CELLS / BLOCK_CELLS | 0;   // 8192 blocks
  var BLOCK_BITMAP_WORDS = BLOCK_MAX >> 5;            // 256 u32 = 1 KB
  var LIQUID_SPARSE = 1;              // live via setSimParam('SPARSE', 0/1)
  // Draw the surface composite by occupied tile. 0 covers the whole canvas.
  var LIQUID_SURFACE_TILES = 1;
  // Fused snow tick (see WGSL_SNOW_TICK_COMMON). 0 selects the separate
  // kernels: setSimParam('SNOW_TICK', 0) or boot ?wdbg=SNOW_TICK:0.
  var LIQUID_SNOW_TICK = 1;
  // Every pass of the water solver skips snow, so with nothing but snow in the
  // pool all of them are idle. 1 leaves them out; 0 always runs them.
  var LIQUID_SKIP_IDLE = 1;
  // Hybrid gate: the sparse bookkeeping (extra passes, the args copy, the
  // tiny dispatches) is a FIXED ~0.35 ms/frame on desktop Metal, while the
  // dense chain's cost is LINEAR in bbox cells. Below this many cells the
  // dense chain is provably cheap and runs instead; above it the sparse
  // chain caps the blowup (a 2^21-cell bbox measured 4.1 ms sparse vs
  // >7.4 ms dense on an M-series — and the gap is what saves Mali). The
  // runFrame gate has 2x hysteresis so a bbox hovering at the threshold
  // cannot flap modes (each dense->sparse entry pays one denseClearAll).
  // Live via setSimParam('SPARSE_MIN_CELLS'); harness/self-test chains
  // ignore the gate (they always exercise the lever-selected path).
  var LIQUID_SPARSE_MIN_CELLS = 32768;

  /* ---- Stage 6 — terrain bitmask sizing ------------------------------
   * The collide kernel samples a 1-bit-per-tile solidity mask covering
   * the live-particle tile bbox plus a 1-tile halo (so the +/-r collision
   * probes — r ~ 1.06 world px — never read past the rect). Particles
   * cluster in ponds, so the tile bbox is small and bounded; this cap is
   * a 512x512-tile region (16384 px square — far larger than any pond +
   * halo) packed into 8 KB. If a degenerate particle spread ever exceeds
   * it, computeTerrainBounds clamps and the kernel cannot index past the
   * buffer (mirrors the GRID_MAX_CELLS cap behaviour).
   * -------------------------------------------------------------------- */
  var TERRAIN_MAX_TILES = 1 << 18;          // 262,144 tiles — bitmask cap
  var TERRAIN_MASK_WORDS = TERRAIN_MAX_TILES >> 5;  // u32 words (1 bit/tile)
  // v15.1 — was 1 (sized for the +/-r collide probes). The rocket-wake
  // occlusion march (wakeLineClear) samples the nozzle->cell segment, and
  // out-of-rect samples read NON-solid, so the mask must cover the walls
  // between a nozzle and any wake-eligible cell. The plume reaches at most
  // TILE*5.5 from a nozzle, so a 6-tile halo around the water bbox covers
  // every possible segment (cell in rect, nozzle <= 5.5 tiles away). Costs
  // a slightly larger per-frame mask fill; still far under the cap.
  var TERRAIN_HALO = 6;

  /* ---- Stage 3 — fixed-point scatter scale --------------------------
   * WGSL has no float atomics, so the P2G cell accumulators are
   * array<atomic<i32>>. Each splat contribution is encoded as
   * i32(round(value * FIXED_SCALE)) and atomicAdd'd; the normalize /
   * readback decode back with f32(x) / FIXED_SCALE. 2^20 keeps a ~1e-6
   * quantum while leaving headroom: a busy cell carries O(tens), so
   * tens * 2^20 ~ 1e8 is well under i32's 2.1e9 range. Momentum is
   * signed — two's-complement atomicAdd handles negative values.
   * ------------------------------------------------------------------- */
  var FIXED_SCALE = 1048576.0;        // 2^20

  /* ---- GPU buffer layout — persistent particle state -----------------
   * 4 storage buffers, array-of-structs, indexed by particle slot
   * [0, count). The 15 persistent CPU arrays in sluice.js
   * (liquidX/Y/VX/VY, liquidG00..G11, liquidDensity, liquidAeration,
   * liquidType/Origin/Sleeping/Frozen/RestFrames) pack into:
   *
   *   pos     vec4<f32>   (x, y, vx, vy)
   *   affine  vec4<f32>   (G00, G01, G10, G11)  — the APIC "C" matrix
   *   aux     vec4<f32>   (density, aeration, _, _)  — 2 spare lanes
   *   flag    u32         bitpack: type[0:1,6] origin[2:3] sleeping[4]
   *                       frozen[5] restFrames[8:23]
   *
   * 52 bytes/particle. Per-step scratch (LX/LY/W/Nbrs/...) and the
   * cell + hash buffers are GPU-only and arrive in Stages 2-3.
   * -------------------------------------------------------------------- */

  function buildBuffers(instance) {
    var dev = instance.device;
    var n = instance.maxParticles;
    function mk(label, bytes) {
      return dev.createBuffer({
        label: label,
        size: bytes,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC
      });
    }
    // Bores use the existing terrain binding. Reserve room for one cut
    // per 8 x 8 grid cells (a tile spans 12.8 x 12.8 cells), including a
    // margin beyond the active solver. Other hosts retain their old size.
    var terrainWords = instance.liquid && instance.liquid.getTerrainBoreRows
      ? 3 * TERRAIN_MASK_WORDS + GRID_MAX_CELLS / 2 : TERRAIN_MASK_WORDS;
    instance.buf = {
      pos:    mk('liquid.pos',    n * 16),
      affine: mk('liquid.affine', n * 16),
      aux:    mk('liquid.aux',    n * 16),
      flag:   mk('liquid.flag',   n * 4),
      snowFallbackCount: mk('snow.fallbackCount', 16),
      snowFallbackIndices: mk('snow.fallbackIndices', n * 4),
      snowFallbackPrimary: mk('snow.fallbackPrimary', n * 48),
      snowGuestCount: mk('snow.guestCount',16),
      snowGuestIndices: mk('snow.guestIndices',n*4),
      snowGuestDispatch: dev.createBuffer({label:'snow.guestDispatch',size:16,usage:GPUBufferUsage.INDIRECT|GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC}),
      snowFallbackDispatch: dev.createBuffer({label:'snow.fallbackDispatch',size:16,usage:GPUBufferUsage.INDIRECT | GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC}),
      /* ---- Stage 2 — spatial grid (count-sort) ----
       * cellCount  : atomic<u32>/cell — particles landing in each cell.
       * cellStart  : u32/cell — exclusive prefix-sum of cellCount; the
       *              first sortedIdx slot owned by each cell.
       * cellCursor : atomic<u32>/cell — working copy of cellStart that
       *              the scatter kernel bumps as it places particles.
       * blockSums  : u32/scan-block — per-workgroup totals from the
       *              prefix-sum pass A, scanned in pass B.
       * cellOf     : u32/particle — flat cell index (cy*gridW+cx).
       * sortedIdx  : u32/particle — particle indices grouped by cell. */
      cellCount:  mk('liquid.cellCount',  GRID_MAX_CELLS * 4),
      cellStart:  mk('liquid.cellStart',  GRID_MAX_CELLS * 4),
      cellCursor: mk('liquid.cellCursor', GRID_MAX_CELLS * 4),
      blockSums:  mk('liquid.blockSums',  SCAN_BLOCKS * 4),
      cellOf:     mk('liquid.cellOf',     n * 4),
      sortedIdx:  mk('liquid.sortedIdx',  n * 4),
      /* ---- Stage 3 — P2G fixed-point cell accumulators ----
       * The particle->grid scatter splats into these via i32 atomicAdd
       * (WGSL lacks float atomics). Each is GRID_MAX_CELLS wide; only
       * the gridW*gridH prefix is cleared + used per build. Decode is
       * f32(x) / FIXED_SCALE.
       *   cellMass    : mass accumulator (sum of B-spline weights).
       *   cellOilMass : two fixed-point planes, oil mass followed by snow
       *                 mass at GRID_MAX_CELLS. Sharing the allocation keeps
       *                 the existing storage-binding requirements.
       *   cellAeration: weighted aeration; mass-normalized post-scatter.
       *   cellVX/VY   : APIC momentum, affine-corrected per stencil
       *                 corner — signed, two's-complement atomicAdd. */
      cellMass:    mk('liquid.cellMass',    GRID_MAX_CELLS * 4),
      cellOilMass: mk('liquid.cellOilSnowMass', GRID_MAX_CELLS * 8),
      cellAeration:mk('liquid.cellAeration',GRID_MAX_CELLS * 4),
      cellVX:      mk('liquid.cellVX',      GRID_MAX_CELLS * 4),
      cellVY:      mk('liquid.cellVY',      GRID_MAX_CELLS * 4),
      /* v25.56 BATH B1: fixed-point heat accumulator (pressure layout:
       * splat by gridPressure, normalized by heatNormalize, read by G2P).
       * Cleared with the DV impulses (dense) / heatClearSparse (sparse). */
      cellHeat:    mk('liquid.cellHeat',    GRID_MAX_CELLS * 4),
      /* ---- Stage 4 — pressure impulse + resolved cell velocity ----
       * cellDVX/DVY  : fixed-point i32 atomics — the weakly-compressible
       *               pressure impulse scattered by the pressure kernel
       *               (same FIXED_SCALE encoding + signed two's-complement
       *               atomicAdd as the Stage-3 momentum accumulators).
       *               Zeroed by clearDV before each pressure pass.
       * cellVelX/VelY: plain (non-atomic) f32 — the grid-update kernel
       *               writes the resolved velocity (momentum + impulse) /
       *               mass + gravity here, one thread per cell, each cell
       *               written exactly once. Stage 5's G2P gathers these. */
      cellDVX:     mk('liquid.cellDVX',     GRID_MAX_CELLS * 4),
      cellDVY:     mk('liquid.cellDVY',     GRID_MAX_CELLS * 4),
      cellVelX:    mk('liquid.cellVelX',    GRID_MAX_CELLS * 4),
      cellVelY:    mk('liquid.cellVelY',    GRID_MAX_CELLS * 4),
      /* v26.63: per-cell calm field (f32, 0 lively .. 1 calm; -1 = the
       * v26.64 open sentinel). Updated by the cellState pass each
       * substep; read by G2P (rest brake, quiet tail) and gridBoundary
       * (lateral reach, confinement gate). Deliberately never cleared:
       * origin shifts and block reactivation read a stale value briefly
       * and self-correct within the field's own tau. */
      calmCell:    mk('liquid.calmCell',    GRID_MAX_CELLS * 4),
      /* ---- Stage 6 — terrain solidity bitmask ----
       * 1 bit/tile, row-major over the live-particle tile rect (bbox +
       * halo). The game fills a byte/tile array via the fillTerrainSolid
       * hook; uploadTerrainMask packs it 32 tiles to a u32 and writeBuffers
       * the active prefix. The collide kernel reads it to test solidity. */
      terrainMask: mk('liquid.terrainMask', terrainWords * 4),
      /* ---- v15.0 — sparse active-block grid ----
       * blockBitmap : 1 bit/block — the count kernel marks every block a
       *               particle's 3x3 stencil overlaps (atomicOr).
       * blockList   : compacted active blockIds, blockId order (built by
       *               the single-workgroup compact kernel each build).
       * blockMeta   : lane 0 = active-block count, lanes 1-2 = (1,1) —
       *               the indirect args VALUES. Dawn validates buffer usage
       *               per compute PASS (and by bind-group contents), so one
       *               buffer cannot be writable storage and the indirect
       *               source; the compact pass writes here and a 16-byte
       *               copyBufferToBuffer (transfer scope) publishes it to:
       * blockDispatch: the dispatchWorkgroupsIndirect args buffer — INDIRECT
       *               usage only, never bound as storage, so every indirect
       *               cell-space dispatch is conflict-free. The GPU sizes
       *               every pass itself; the CPU never reads the count. */
      blockBitmap: mk('liquid.blockBitmap', BLOCK_BITMAP_WORDS * 4),
      blockList:   mk('liquid.blockList',   BLOCK_MAX * 4),
      blockMeta:   mk('liquid.blockMeta',   16),
      blockDispatch: dev.createBuffer({
        label: 'liquid.blockDispatch',
        size: 16,
        usage: GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_DST
      })
    };
    // Params uniform — grid origin/dims + particle count, handed to
    // every grid kernel. std140-friendly: 20 lanes, 80 bytes. Lanes 0-5
    // are u32 (count/dims/origin/cells); lanes 6-7 are f32 (stepDt,
    // invCell) for the P2G splat; lanes 8-10 are f32 (COLS, TILE,
    // TOTAL_ROWS) — the world constants the Stage-5 G2P kernel needs for
    // its world-bounds position clamp; lane 11 is padding. Lanes 12-15
    // are the Stage-6 terrain-mask tile rect: originCol/originRow (i32 bit
    // pattern — either can be negative; the moon lives at negative rows),
    // tileW/tileH (u32). Lanes 16-19 are the v14.31 active-region box
    // (minX, minY, maxX, maxY world px) — the camera-derived cull region;
    // the kernels' per-particle guard early-returns any particle outside
    // it. paramsHost (u32 view) and paramsHostF (f32 view) alias one
    // ArrayBuffer so a single writeBuffer pushes the whole struct.
    instance.paramsBuf = dev.createBuffer({
      label: 'liquid.gridParams',
      size: 80,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
    });
    var paramsAB = new ArrayBuffer(80);
    instance.paramsHost = new Uint32Array(paramsAB);
    instance.paramsHostF = new Float32Array(paramsAB);
    // Stage 8 — GameParams uniform: the live game state the grid-update
    // wake kernels + the collide miner test read each frame. Each buffer is
    // GS_PARAM_LANES*4 bytes (see the WGSL_GAME_PARAMS banner for the lane
    // layout). Each immutable slot carries the interpolated guest pose for
    // one fixed substep; writeGameParams() fills every slot before the
    // per-frame GPU chain.
    instance.gameParamsBufs = [];
    var slotCount = instance.frameSteps || LIQUID_MAX_SUBSTEPS;
    for (var gpb = 0; gpb < slotCount; gpb++) {
      instance.gameParamsBufs.push(dev.createBuffer({
        label: 'liquid.gameParams.' + gpb,
        size: GS_PARAM_LANES * 4,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
      }));
    }
    // Slot zero stays aliased for the standalone stage harnesses.
    instance.gameParamsBuf = instance.gameParamsBufs[0];
    // 15 legacy vec4 lanes + guest meta + guest ring vertices, sized from
    // the GS_* constants (v26.09; see the derivation at GS_META_BASE).
    instance.gameParamsHost = new Float32Array(GS_PARAM_LANES * slotCount);
    if (instance.curveBoundaryFactory) instance.curveBoundary = instance.curveBoundaryFactory(instance,
      {slots:slotCount});
    // v14.26 — SimParams uniform: the live-tunable fluid-feel physics
    // constants every compute kernel reads. 94 vec4 = 1504 bytes, including
    // five curved bath liners and the bounded bath thermal field. See WGSL_SIM_PARAMS for the lane layout. simParamsHost
    // is the f32 staging view; writeSimParams() fills it from the module
    // LIQUID_* vars and a single writeBuffer pushes it before the per-frame
    // GPU chain (and before each harness run* call). Bind groups bind the
    // whole buffer (no explicit size), so the larger buffer needs no other
    // change.
    instance.simParamsBuf = dev.createBuffer({
      label: 'liquid.simParams',
      size: 1504,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
    });
    instance.simParamsHost = new Float32Array(376);   // 20 base + 74 thermal vec4 lanes
    // CPU-side staging arrays, allocated once and reused for upload.
    // terrainSolid is the byte/tile array the game fills; terrainMask is
    // its bit-packed (32 tiles/u32) form uploaded to the GPU.
    instance.staging = {
      pos:    new Float32Array(n * 4),
      affine: new Float32Array(n * 4),
      aux:    new Float32Array(n * 4),
      flag:   new Uint32Array(n),
      terrainSolid: new Uint8Array(TERRAIN_MAX_TILES),
      terrainMask:  new Uint32Array(terrainWords)
    };
    instance.buffersReady = true;
  }

  // Pack the live CPU liquid arrays into the staging arrays and
  // writeBuffer them to the GPU. Returns the uploaded particle count.
  // (Pre-Stage-8 this is a seeding/verification path; once the GPU
  // owns the state there is no per-frame upload.)
  //
  // stripFrozen (v24.112): the LIVE runFrame path passes true. The frozen
  // bit is the CPU solver's off-region perf flag; under the GPU the kernels
  // already cull by the live region box, but a frozen bit seeded from the
  // CPU-driven boot frames could never be cleared again (the CPU classifier
  // stops running once simActive flips), leaving a wide pond's far side
  // permanently skipped AND invisible (the render collapses frozen quads).
  // The boot self-tests keep packing frozen as-is (their CPU references
  // snapshot the same arrays, so both sides must agree).
  /* v15.0 — re-establish the sparse global-zero invariant: zero every cell
   * buffer end to end with encoder clearBuffer (a transfer op — no pipeline
   * needed, so it works before any pipeline is built). Called on every FULL
   * particle upload (first seed, CPU-solver handoff, every harness/self-test
   * run) and on a dense->sparse lever flip; the live sparse chain never
   * needs it (its end-of-sub-step indirect clear keeps the invariant). */
  function denseClearAll(instance) {
    if (!instance.buffersReady || !instance.device) return;
    var b = instance.buf;
    var enc = instance.device.createCommandEncoder({ label: 'liquid.denseClearAll' });
    enc.clearBuffer(b.cellCount);
    enc.clearBuffer(b.cellStart);
    enc.clearBuffer(b.cellCursor);
    enc.clearBuffer(b.cellMass);
    enc.clearBuffer(b.cellOilMass);  // both oil and snow mass planes
    enc.clearBuffer(b.cellAeration);
    enc.clearBuffer(b.cellVX);
    enc.clearBuffer(b.cellVY);
    enc.clearBuffer(b.cellDVX);
    enc.clearBuffer(b.cellDVY);
    enc.clearBuffer(b.cellVelX);
    enc.clearBuffer(b.cellVelY);
    enc.clearBuffer(b.cellHeat);
    enc.clearBuffer(b.blockBitmap);
    enc.clearBuffer(b.blockMeta);
    enc.clearBuffer(b.blockDispatch);
    instance.queue.submit([enc.finish()]);
  }

  function uploadParticles(instance, stripFrozen) {
    if(instance.readbackPending)instance.readbackOpsInvalid=true;
    var L = instance.liquid;
    if (!L || !instance.buffersReady) return 0;
    var count = L.getCount() | 0;
    if (count > instance.maxParticles) count = instance.maxParticles;
    var a = L.arrays;
    var sp = instance.staging.pos, sa = instance.staging.affine,
        sx = instance.staging.aux, sf = instance.staging.flag;
    for (var i = 0; i < count; i++) {
      var p = i * 4;
      sp[p]     = a.x[i];   sp[p + 1] = a.y[i];
      sp[p + 2] = a.vx[i];  sp[p + 3] = a.vy[i];
      sa[p]     = a.g00[i]; sa[p + 1] = a.g01[i];
      sa[p + 2] = a.g10[i]; sa[p + 3] = a.g11[i];
      sx[p]     = a.density[i]; sx[p + 1] = a.aeration[i];
      sx[p + 2] = 0; sx[p + 3] = 0;
      sf[i] = (a.type[i] & 3) | ((a.type[i] & 4) << 4) | ((a.origin[i] & 3) << 2) |
              ((a.sleeping[i] & 1) << 4) |
              (stripFrozen ? 0 : ((a.frozen[i] & 1) << 5)) |
              ((a.restFrames[i] & 0xffff) << 8);
    }
    if (count > 0) {
      var q = instance.queue;
      q.writeBuffer(instance.buf.pos,    0, sp, 0, count * 4);
      q.writeBuffer(instance.buf.affine, 0, sa, 0, count * 4);
      q.writeBuffer(instance.buf.aux,    0, sx, 0, count * 4);
      q.writeBuffer(instance.buf.flag,   0, sf, 0, count);
    }
    // v15.0 — a full upload is one of the sparse invariant's entry points
    // (boot self-tests leave the cell buffers dirty in blocks the next grid
    // mapping treats as inactive; a CPU-solver handoff arrives after dense
    // frames that never end-cleared). Cheap (transfer-queue clears) and
    // rare on the live path (first seed / handoff only).
    denseClearAll(instance);
    instance.uploadedCount = count;
    return count;
  }

  /* ---- Stage 2 — grid build ------------------------------------------
   * computeGridBounds: scan the uploaded CPU snapshot for the integer
   * cell-space bounding box, set instance.grid {originX,originY,w,h},
   * and push it to the Params uniform. Done CPU-side because the bbox
   * is needed before the GPU kernels can index cells; the per-particle
   * cell math itself stays on the GPU.
   *
   * Stage 3 — the P2G stencil reaches +/-1 cell from a particle's base
   * cell, so the bbox is padded by GRID_MARGIN (1) cell on every side:
   * the origin shifts out by one and the dims grow by two. That keeps
   * all 9 stencil cells of every edge particle inside the dense grid
   * (the GPU clamps strays anyway, but the margin means no real
   * particle's splat is ever clipped). The Stage 2 count-sort is
   * unaffected — a wider grid with the same particle->cell mapping.
   * -------------------------------------------------------------------- */
  // Stencil halo is 1 cell (the P2G 3x3 splat). v14.2 — padded wider so the
  // grid still encloses every GPU-resident particle on frames where the bbox
  // is scanned from the CPU mirror while the GPU buffers have drifted a few
  // sim steps ahead (runFrame's residency path). v14.5 widened it again: the
  // CPU mirror is refreshed only every LIQUID_READBACK_EVERY frames now, so
  // the mirror-derived bbox can lag that many sim steps — the margin has to
  // cover that drift. Empty perimeter cells are cheap; an under-sized grid
  // would clip edge particles' splats.
  var GRID_MARGIN = 16;

  // v14.5 — kick the GPU->CPU readback only every Nth runFrame, not every
  // frame. The readback's mapAsync is a sync point: doing it per frame stops
  // the browser pipelining GPU work ahead of the CPU, so the frame time came
  // out as CPU + GPU back-to-back (~9.7ms) instead of the overlapped
  // max(CPU,GPU) (~5.9ms). Kicking it rarely restores the overlap. The
  // mirror it feeds is purely game-side (oil-suction probe + the grid bbox)
  // — the renderer reads the GPU buffer directly, so on-screen water is
  // never stale regardless of this.
  var LIQUID_READBACK_EVERY = 20;

  function computeGridBounds(instance, count) {
    var a = instance.liquid.arrays;
    var inv = 1 / instance.cellSize;
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    // v14.31 — cull the bbox to the active region with the SAME test the
    // WGSL kernels' outOfRegion() guard uses, so the grid only encloses
    // the particles the kernels will actually simulate. With the
    // whole-world +/-1e9 region (boot self-tests) the continue never fires.
    var rMinX = instance.regionMinX, rMinY = instance.regionMinY;
    var rMaxX = instance.regionMaxX, rMaxY = instance.regionMaxY;
    var boundsCount = instance.toyNativeExtension ? 0 : count;
    for (var i = 0; i < boundsCount; i++) {
      var px = a.x[i], py = a.y[i];
      if (px < rMinX || px > rMaxX || py < rMinY || py > rMaxY) continue;
      var cx = Math.floor(px * inv);
      var cy = Math.floor(py * inv);
      if (cx < minX) minX = cx;
      if (cx > maxX) maxX = cx;
      if (cy < minY) minY = cy;
      if (cy > maxY) maxY = cy;
    }
    var hasActiveParticles = isFinite(minX);
    if (!hasActiveParticles) { minX = 0; maxX = 0; minY = 0; maxY = 0; }
    // A first pour has only a tiny, delayed CPU snapshot near the nozzle.
    // Its resident GPU jet can cross the fixed halo before the next readback,
    // lose its grid stencil and flatten against an invisible moving shelf.
    // Enclose the known vessel immediately when that snapshot is in a bath.
    // Test against the original bounds so empty upper tubs cannot chain-expand
    // the grid. Outdoor particles retain their usual tightly fitted domain.
    var sourceMinX = minX / inv, sourceMaxX = maxX / inv;
    var sourceMinY = minY / inv, sourceMaxY = maxY / inv;
    var bowls = instance.bathBowls;
    if (hasActiveParticles && bowls) for (var bowl = 0; bowl < bowls.length; bowl += 4) {
      var left = bowls[bowl], right = bowls[bowl + 1];
      var lip = bowls[bowl + 2], depth = bowls[bowl + 3];
      var top = lip - 7 * instance.worldTile, bottom = lip + depth + 4;
      if (!(depth > 0) || sourceMaxX < left || sourceMinX > right ||
          sourceMaxY < top || sourceMinY > bottom ||
          right < rMinX || left > rMaxX || bottom < rMinY || top > rMaxY) continue;
      minX = Math.min(minX, Math.floor(Math.max(left, rMinX) * inv));
      maxX = Math.max(maxX, Math.floor(Math.min(right, rMaxX) * inv));
      maxY = Math.max(maxY, Math.floor(Math.min(bottom, rMaxY) * inv));
    }
    // A machine declares a fixed simulation domain. GPU particles can travel
    // beyond a delayed CPU mirror before its next readback arrives.
    var pressureDomain = instance.pressureModel && instance.pressureModel.enabled
      ? instance.pressureModel.nativeDomain : instance.toyNativeDomain || null;
    if (pressureDomain) {
      minX = Math.min(minX, Math.floor(pressureDomain.minX * inv));
      minY = Math.min(minY, Math.floor(pressureDomain.minY * inv));
      maxX = Math.max(maxX, Math.ceil(pressureDomain.maxX * inv));
      maxY = Math.max(maxY, Math.ceil(pressureDomain.maxY * inv));
    }
    // Pad the bbox by the stencil halo so edge particles' 3x3 splat
    // cells are all in-grid.
    minX -= GRID_MARGIN; minY -= GRID_MARGIN;
    maxX += GRID_MARGIN; maxY += GRID_MARGIN;
    var gw = (maxX - minX + 1) | 0;
    var gh = (maxY - minY + 1) | 0;
    if (gw < 1) gw = 1;
    if (gh < 1) gh = 1;
    // v15.0 — pad both dims up to multiples of BLOCK_W (16) so the sparse
    // 16x16 blocks tile the grid exactly (bw = gridW >> 4 in-shader, every
    // block cell a valid dense index, and the 2^21-cell cap is exactly
    // 8192 blocks). Padding cells are empty and — under the sparse path —
    // never touched; under the dense path they cost the same as the old
    // GRID_MARGIN perimeter cells.
    gw = (gw + BLOCK_W - 1) & ~(BLOCK_W - 1);
    gh = (gh + BLOCK_W - 1) & ~(BLOCK_W - 1);
    var capped = false;
    if (gw * gh > GRID_MAX_CELLS) {
      // On unusually wide mobile scenes the game can continue with its
      // CPU mirror. Do that before a clamped grid can cut a moving pool.
      if (touchGrid && instance.simActive) throw new Error('Mobile water grid exceeded its storage budget');
      // Active-region capping is a later-stage concern; the GRID_MAX_CELLS
      // cap is sized to clear a default world's whole-particle bbox. If
      // this fires, log loudly and clamp so the kernels cannot index past
      // the fixed cell buffers. Shrink in block steps so the dims stay
      // multiples of BLOCK_W.
      capped = true;
      try {
        console.warn('LiquidWGPU Stage 2: grid ' + gw + 'x' + gh +
          ' = ' + (gw * gh) + ' cells exceeds ' + GRID_MAX_CELLS +
          '-cell cap — clamping.');
      } catch (_) {}
      while (gw * gh > GRID_MAX_CELLS && gh > BLOCK_W) gh -= BLOCK_W;
      while (gw * gh > GRID_MAX_CELLS && gw > BLOCK_W) gw -= BLOCK_W;
    }
    instance.grid = {
      originX: minX, originY: minY, w: gw, h: gh,
      cells: gw * gh, capped: capped
    };
    var ph = instance.paramsHost;
    var phf = instance.paramsHostF;
    ph[0] = count >>> 0;
    ph[1] = gw >>> 0;
    ph[2] = gh >>> 0;
    // originX/Y can be negative — reinterpret the i32 bit pattern as
    // u32 for the uniform, the WGSL side reads it back with bitcast.
    ph[3] = minX | 0;
    ph[4] = minY | 0;
    ph[5] = (gw * gh) >>> 0;     // total active cells
    // Lanes 6-7 — f32 P2G params. stepDt scales particle velocity into
    // cell-space momentum; invCell converts world px -> cell units.
    phf[6] = instance.stepDt;
    phf[7] = 1 / instance.cellSize;
    // Lanes 8-10 — f32 world constants for the Stage-5 G2P world-bounds
    // position clamp. Static for a run; rewritten here so a single
    // writeBuffer keeps pushing the whole struct.
    phf[8]  = instance.worldCols;
    phf[9]  = instance.worldTile;
    phf[10] = instance.worldTotalRows;
    // Lanes 16-19 — v14.31 active-region box (world px). The kernels'
    // per-particle guard early-returns any particle outside this box,
    // before it computes a cell index, so the smaller grid is never
    // indexed out of bounds.
    phf[16] = instance.regionMinX;
    phf[17] = instance.regionMinY;
    phf[18] = instance.regionMaxX;
    phf[19] = instance.regionMaxY;
    instance.queue.writeBuffer(instance.paramsBuf, 0, ph);
    return instance.grid;
  }

  /* ---- Stage 6 — terrain bitmask bounds + upload ----------------------
   * computeTerrainBounds: scan the uploaded CPU snapshot for the integer
   * TILE-space bounding box of the live particles, pad by TERRAIN_HALO so
   * the +/-r collision probes never read past the rect, clamp to the
   * TERRAIN_MAX_TILES cap, store instance.terrain {originCol,originRow,
   * w,h} and push the tile rect into Params lanes 12-15 (a partial
   * writeBuffer of the 16-byte tail — independent of computeGridBounds'
   * whole-struct push). Done CPU-side, like computeGridBounds: the bbox
   * is needed before the game can fill the mask.
   *
   * uploadTerrainMask: ask the game (the fillTerrainSolid hook) to fill a
   * byte/tile solidity array for the rect, pack it 32 tiles to a u32, and
   * writeBuffer the active prefix to the terrainMask GPU buffer. Returns
   * the rect cell count (0 if no hook / no particles).
   * -------------------------------------------------------------------- */
  function computeTerrainBounds(instance, count) {
    var a = instance.liquid.arrays;
    var invTile = 1 / instance.worldTile;
    var minC = Infinity, minR = Infinity, maxC = -Infinity, maxR = -Infinity;
    var boundsCount = instance.toyNativeExtension ? 0 : count;
    for (var i = 0; i < boundsCount; i++) {
      var tc = Math.floor(a.x[i] * invTile);
      var tr = Math.floor(a.y[i] * invTile);
      if (tc < minC) minC = tc;
      if (tc > maxC) maxC = tc;
      if (tr < minR) minR = tr;
      if (tr > maxR) maxR = tr;
    }
    if (!isFinite(minC)) { minC = 0; maxC = 0; minR = 0; maxR = 0; }
    // Keep all declared machine walls present between CPU mirror updates.
    var pressureDomain = instance.pressureModel && instance.pressureModel.enabled
      ? instance.pressureModel.nativeDomain : instance.toyNativeDomain || null;
    if (pressureDomain) {
      minC = Math.min(minC, Math.floor(pressureDomain.minX * invTile));
      minR = Math.min(minR, Math.floor(pressureDomain.minY * invTile));
      maxC = Math.max(maxC, Math.ceil(pressureDomain.maxX * invTile));
      maxR = Math.max(maxR, Math.ceil(pressureDomain.maxY * invTile));
    }
    // Pad by the probe halo — the collide probes reach +/-r (~1.06 px)
    // beyond a particle, which can cross into the neighbour tile.
    minC -= TERRAIN_HALO; minR -= TERRAIN_HALO;
    maxC += TERRAIN_HALO; maxR += TERRAIN_HALO;
    var tw = (maxC - minC + 1) | 0;
    var th = (maxR - minR + 1) | 0;
    if (tw < 1) tw = 1;
    if (th < 1) th = 1;
    var capped = false;
    if (tw * th > TERRAIN_MAX_TILES) {
      // Ponds keep the tile bbox small; the cap is sized to clear any real
      // pond + halo. If a degenerate spread trips it, log + clamp so the
      // collide kernel cannot index past the fixed bitmask buffer.
      capped = true;
      try {
        console.warn('LiquidWGPU Stage 6: terrain rect ' + tw + 'x' + th +
          ' = ' + (tw * th) + ' tiles exceeds ' + TERRAIN_MAX_TILES +
          '-tile cap — clamping.');
      } catch (_) {}
      while (tw * th > TERRAIN_MAX_TILES && th > 1) th--;
      while (tw * th > TERRAIN_MAX_TILES && tw > 1) tw--;
    }
    instance.terrain = {
      originCol: minC, originRow: minR, w: tw, h: th,
      tiles: tw * th, capped: capped
    };
    var ph = instance.paramsHost;
    // Lanes 12-15 — the terrain tile rect. originCol/Row can be negative
    // (the moon lives at negative rows), so store the i32 bit pattern;
    // the WGSL side reads it back with bitcast.
    ph[12] = minC | 0;
    ph[13] = minR | 0;
    ph[14] = tw >>> 0;
    ph[15] = th >>> 0;
    // Partial push — just the 16-byte tail (lanes 12-15 at byte 48), so
    // this stays independent of computeGridBounds' whole-struct write.
    instance.queue.writeBuffer(instance.paramsBuf, 48, ph, 12, 4);
    return instance.terrain;
  }

  function uploadTerrainMask(instance) {
    var t = instance.terrain;
    if (!t || t.tiles <= 0) return 0;
    var hook = instance.liquid && instance.liquid.fillTerrainSolid;
    var solid = instance.staging.terrainSolid;
    var mask  = instance.staging.terrainMask;
    var tiles = t.tiles;
    var words = (tiles + 31) >> 5;
    var changed = false;
    var getRows = instance.liquid && instance.liquid.getTerrainBoreRows;
    var tail = 3 * words;
    if (typeof hook === 'function') {
      hook(t.originCol, t.originRow, t.w, t.h, solid);
    } else {
      // No game hook — treat the whole region as non-solid (the collide
      // kernel then becomes a pure world-bounds clamp). Belt-and-braces;
      // the game always passes fillTerrainSolid.
      for (var z = 0; z < tiles; z++) solid[z] = 0;
    }
    // The first plane still means 'any solid'. For worlds with cuts,
    // each group of 32 tiles has a second bitset for partial cells and a
    // pointer to their tightly packed 32-row masks in increasing tile order.
    // A popcount locates a cut without searching a list in the shaders.
    for (var w = 0; w < words; w++) {
      var bits = 0, bores = 0, start = tail;
      var base = w << 5;
      var lim = Math.min(32, tiles - base);
      for (var k = 0; k < lim; k++) {
        var idx = base + k;
        if (!solid[idx]) continue;
        bits |= 1 << k;
        if (solid[idx] !== 2 || !getRows || tail + 32 > mask.length) continue;
        var rows = getRows(t.originRow + Math.floor(idx / t.w), t.originCol + idx % t.w);
        if (!rows) continue;
        bores |= 1 << k;
        for (var y = 0; y < 32; y++, tail++) {
          if (mask[tail] !== rows[y]) changed = true;
          mask[tail] = rows[y];
        }
      }
      if (mask[w] !== (bits >>> 0)) changed = true;
      mask[w] = bits >>> 0;
      if (getRows) {
        if (mask[words + w] !== (bores >>> 0) || (bores && mask[2 * words + w] !== start)) changed = true;
        mask[words + w] = bores >>> 0;
        mask[2 * words + w] = start;
      }
    }
    var boreWords = tail > 3 * words ? words : 0;
    if (instance.paramsHost[11] !== boreWords) {
      instance.paramsHost[11] = boreWords;
      instance.queue.writeBuffer(instance.paramsBuf, 44, instance.paramsHost, 11, 1);
    }
    // Uncut views transfer just the original bitmask. Never transfer the
    // unused capacity or re-upload a stationary cut in an unchanged view.
    var used = boreWords ? tail : words;
    if (changed || instance.terrainMaskWords !== used) {
      instance.queue.writeBuffer(instance.buf.terrainMask, 0, mask, 0, used);
      instance.terrainMaskWords = used;
    }
    return tiles;
  }

  /* ---- Stage 8 — game-coupled state upload ----------------------------
   * writeGameParams: ask the game (the getGameState hook) for the live
   * player, rocket, explosion and guest state, then pack one interpolated
   * guest pose per fixed substep into immutable GameParams uniforms. Run
   * once per frame before the GPU chain so grid-update and collision see
   * the right game state for each batched substep.
   *
   * The hook returns plain JS (no GPU types); the CPU side does the
   * t-gating + blast-scale precompute so the kernels stay branch-light.
   * If the hook is absent or returns nothing, the uniform is zeroed —
   * every kernel's game-coupled path then no-ops (active flags are 0).
   * -------------------------------------------------------------------- */
  function writeGameParams(instance, subSteps, activeSlotsOnly) {
    var allGh = instance.gameParamsHost;
    var bufs = instance.gameParamsBufs;
    if (!allGh || !bufs) return;
    var slots = subSteps | 0;
    if (slots < 1) slots = 1;
    var allSlots = frameSlots(instance);
    if (slots > allSlots) slots = allSlots;
    var hook = instance.liquid && instance.liquid.getGameState;
    var gs = (typeof hook === 'function') ? hook() : null;
    if (instance.curveBoundary) instance.curveBoundary.prepare(gs,
      {steps:slots,writeSlots:activeSlotsOnly?slots:allSlots,h:instance.stepDt || LIQUID_SUBSTEP_DT,
       clock:instance.simulationClock,seconds:slots*(instance.stepDt || LIQUID_SUBSTEP_DT)});
    // Every live reader uses slot zero or a substep below slots. Prepare each
    // used slot before its commands; standalone fixtures still populate all five.
    for (var slot = 0; slot < (activeSlotsOnly ? slots : allSlots); slot++) {
      var gh = allGh.subarray(slot * GS_PARAM_LANES, (slot + 1) * GS_PARAM_LANES);
      // Leave the ray tail alone between blasts. No ordinary frame needs
      // to upload those distances, even with a full cast of guest bodies.
      var usedLanes = GS_RAY_BASE;
      gh.fill(0, 0, usedLanes);
      // The host supplies the latest ring pose plus world-px/s face
      // velocities. Rewind the early water substeps along those velocities
      // so a batched frame sees a moving boundary, not the final pose N
      // times. A pressure model with one geometry snapshot per host frame
      // uses that same pose in collision. Extra slots hold the final pose.
      var liveSlot = slot < slots ? slot : slots - 1;
      var frameGeometry = instance.pressureModel && instance.pressureModel.enabled && instance.pressureModel.frameGeometry;
      var backTime = frameGeometry ? 0 : (slots - 1 - liveSlot) * (instance.stepDt || LIQUID_SUBSTEP_DT);
      if (gs) {
      // Rewind the wind and exhaust phase along with the moving nozzles.
      if (gs.wind || gs.airTime) {
        gh[GS_WIND] = gs.wind || 0;
        gh[GS_WIND + 1] = (gs.travel || 0) - backTime * (gs.wind || 0) / LIQUID_TIMESCALE;
        gh[GS_WIND + 2] = gs.ground || 0;
        gh[GS_WIND + 3] = (gs.airTime || 0) - backTime / LIQUID_TIMESCALE;
      }
      // player vec4 — lanes 0-3: (active, worldX, worldY, dir).
      var pl = gs.player;
      var sweep = pl && pl.active && pl.sweep;
      var pose = sweep ? sweep.sample((liveSlot + 1) / slots) : null;
      var shiftX = pose ? pose.ox - pl.x : 0, shiftY = pose ? pose.oy - pl.y : 0;
      if (pl && pl.active) {
        gh[0] = 1;
        gh[1] = pose ? pose.ox : (pl.x || 0) - (pl.vx || 0) * backTime;
        gh[2] = pose ? pose.oy : (pl.y || 0) - (pl.vy || 0) * backTime;
        gh[GS_MOTION] = pl.wet || 0;
        gh[GS_MOTION+1] = pl.load || 0;
        gh[GS_MOTION + 2] = sweep ? sweep.omega : 0;
        gh[GS_MOTION + 3] = sweep ? 1 / LIQUID_TIMESCALE : 1;
        gh[3] = (pl.dir < 0) ? -1 : 1;
      }
      if (pl && pl.active) {
        var hull = pose || pl.hull, hn = hull ? Math.min(GS_RIG_POINTS, hull.n) : DEFAULT_RIG_HULL.length / 2;
        var hl = Infinity, ht = Infinity, hr = -Infinity, hb = -Infinity;
        gh[GS_RIG_BASE] = hn;
        if(pl.fan && pl.fan.power){
          gh[GS_RIG_BASE+1]=pl.fan.dx;
          gh[GS_RIG_BASE+2]=pl.fan.dy;
          gh[GS_RIG_BASE+3]=pl.fan.power;
        }
        for (var hi = 0; hi < hn; hi++) {
          var hj = (hi + 1) % hn, hx, hy, hnx, hny;
          if (hull) { hx = hull.x[hi]; hy = hull.y[hi]; hnx = hull.nx[hi]; hny = hull.ny[hi]; }
          else {
            var hd = pl.dir < 0 ? -1 : 1;
            var lx = DEFAULT_RIG_HULL[hi * 2], ly = DEFAULT_RIG_HULL[hi * 2 + 1];
            var ex = (DEFAULT_RIG_HULL[hj * 2] - lx) * hd, ey = DEFAULT_RIG_HULL[hj * 2 + 1] - ly;
            var len = Math.hypot(ex, ey);
            hx = (pl.x || 0) + (hd < 0 ? LIQUID_PLAYER_W - lx : lx); hy = (pl.y || 0) + ly;
            hnx = ey / len * hd; hny = -ex / len * hd;
          }
          if (!pose) { hx -= (pl.vx || 0) * backTime; hy -= (pl.vy || 0) * backTime; }
          var lane = GS_RIG_BASE + 8 + hi * 4;
          gh[lane] = hx; gh[lane + 1] = hy; gh[lane + 2] = hnx; gh[lane + 3] = hny;
          hl = Math.min(hl, hx); hr = Math.max(hr, hx); ht = Math.min(ht, hy); hb = Math.max(hb, hy);
        }
        gh[GS_RIG_BASE + 4] = hl; gh[GS_RIG_BASE + 5] = ht;
        gh[GS_RIG_BASE + 6] = hr; gh[GS_RIG_BASE + 7] = hb;
      }
      // rocket vec4 — lanes 4-7: (active, intensity, exDirX, exDirY).
      var rk = gs.rocket;
      var nozN = 0;
      if (rk && rk.active) {
        gh[4] = 1;
        gh[5] = rk.intensity || 0;
        var angle = pose ? pose.tilt - sweep.current.tilt : 0;
        var co = Math.cos(angle), si = Math.sin(angle);
        gh[6] = (rk.exDirX || 0) * co - (rk.exDirY || 0) * si;
        gh[7] = (rk.exDirX || 0) * si + (rk.exDirY || 0) * co;
        var noz = rk.nozzles || [];
        nozN = noz.length;
        if (nozN > GS_MAX_NOZZLES) nozN = GS_MAX_NOZZLES;
        // nozzles array<vec4,4> — lanes 12-27, (x, y, _, _) per nozzle.
        for (var n = 0; n < nozN; n++) {
          var x = noz[n].x || 0, y = noz[n].y || 0;
          var armX = pose ? x - pl.x - LIQUID_PLAYER_W * .5 : 0;
          var armY = pose ? y - pl.y - LIQUID_PLAYER_H * .56 : 0;
          gh[12 + n * 4]     = x + shiftX + (co - 1) * armX - si * armY;
          gh[12 + n * 4 + 1] = y + shiftY + (co - 1) * armY + si * armX;
        }
      }
      // explosions array<vec4,8> — lanes 28-59, (cx, cy, r, blastScale).
      var ex = gs.explosions || [];
      var exN = ex.length;
      if (exN > GS_MAX_EXPLOSIONS) exN = GS_MAX_EXPLOSIONS;
      for (var e = 0; e < exN; e++) {
        gh[28 + e * 4]     = ex[e].cx || 0;
        gh[28 + e * 4 + 1] = ex[e].cy || 0;
        gh[28 + e * 4 + 2] = ex[e].r || 0;
        gh[28 + e * 4 + 3] = ex[e].blastScale || 0;
        if (ex[e].travel > 0 && ex[e].limits && ex[e].limits.length === GS_RAYS) {
          var wave = GS_WAVE_BASE + e * 4;
          var seconds = (instance.stepDt || LIQUID_SUBSTEP_DT) / LIQUID_TIMESCALE;
          // Date the middle of this quantum, excluding the unsimulated
          // fraction still in the bank. The wave moves in game seconds.
          var remainder = LIQUID_FIXED_STEP ? liquidStepAcc / LIQUID_TIMESCALE : 0;
          gh[wave] = ex[e].age - (slots - liveSlot - 0.5) * seconds - remainder;
          gh[wave + 1] = ex[e].travel;
          gh[wave + 2] = ex[e].wet || 0;
          gh[wave + 3] = seconds;
          gh.set(ex[e].limits, GS_RAY_BASE + e * GS_RAYS);
          usedLanes = GS_RAY_BASE + (e + 1) * GS_RAYS;
        }
      }
      // guests meta from lane GS_META_BASE + ring vertices from GS_RING_BASE
      // (v26.05; layout derived since v26.09): per guest, meta = (cx, cy,
      // hw, hh) + (active, ringN, _, _); ring = up to GS_RING x (x, y, vx,
      // vy). A guest without a valid ring is skipped entirely (the kernels
      // only ever walk real silhouettes).
      var gu = gs.guests || [];
      var guN = gu.length;
      if (guN > GS_MAX_GUESTS) guN = GS_MAX_GUESTS;
      for (var q = 0; q < guN; q++) {
        var pts = gu[q].pts;
        var ptN = pts ? (pts.length >> 2) : 0;
        if (ptN < 3) continue;
        if (ptN > GS_RING) ptN = GS_RING;
        // v26.10 — guest mean velocity (motion-aware lateral eviction in
        // the grid kernel). v26.13 derives it from the face velocities for
        // hosts that omit mvx/mvy, which also gives substep interpolation a
        // coherent centre path for the banya and direct-pointer guest.
        var hasMean = typeof gu[q].mvx === 'number' && isFinite(gu[q].mvx) &&
                      typeof gu[q].mvy === 'number' && isFinite(gu[q].mvy);
        var gmvx = hasMean ? gu[q].mvx : 0;
        var gmvy = hasMean ? gu[q].mvy : 0;
        if (!hasMean) {
          for (var pm = 0; pm < ptN; pm++) {
            var pmBase = pm * 4;
            var pmvx = pts[pmBase + 2] || 0;
            var pmvy = pts[pmBase + 3] || 0;
            var pmSp2 = pmvx * pmvx + pmvy * pmvy;
            if (LIQUID_MAX_VEL > 0 && pmSp2 > LIQUID_MAX_VEL * LIQUID_MAX_VEL) {
              var pmSc = LIQUID_MAX_VEL / Math.sqrt(pmSp2);
              pmvx *= pmSc; pmvy *= pmSc;
            }
            gmvx += pmvx; gmvy += pmvy;
          }
          gmvx /= ptN; gmvy /= ptN;
        }
        var gmSp2 = gmvx * gmvx + gmvy * gmvy;
        var gmMax = LIQUID_MAX_VEL;
        if (gmMax > 0 && gmSp2 > gmMax * gmMax) {
          var gmSc = gmMax / Math.sqrt(gmSp2);
          gmvx *= gmSc; gmvy *= gmSc;
        }
        gh[GS_META_BASE + q * 8]     = (gu[q].x || 0) - gmvx * backTime;
        gh[GS_META_BASE + q * 8 + 1] = (gu[q].y || 0) - gmvy * backTime;
        gh[GS_META_BASE + q * 8 + 2] = gu[q].hw || 0;
        gh[GS_META_BASE + q * 8 + 3] = gu[q].hh || 0;
        // A toy membrane uploads the same ring but has no solid interior.
        // Its opt-in two-sided contact companion owns water crossing.
        gh[GS_META_BASE + q * 8 + 4] = gu[q].membrane ? 0 : gu[q].skin ? (gu[q].convex ? (gu[q].convex > 0 ? 3 : 4) : 2) : 1;
        gh[GS_META_BASE + q * 8 + 5] = ptN;
        gh[GS_META_BASE + q * 8 + 6] = gmvx;
        gh[GS_META_BASE + q * 8 + 7] = gmvy;
        var base = GS_RING_BASE + q * GS_RING * 4;
        var skinL = Infinity, skinR = -Infinity, skinT = Infinity, skinB = -Infinity;
        for (var pk = 0; pk < ptN; pk++) {
          var pBase = pk * 4;
          var gvx = pts[pBase + 2] || 0;
          var gvy = pts[pBase + 3] || 0;
          var gvSp2 = gvx * gvx + gvy * gvy;
          if (gmMax > 0 && gvSp2 > gmMax * gmMax) {
            var gvSc = gmMax / Math.sqrt(gvSp2);
            gvx *= gvSc; gvy *= gvSc;
          }
          gh[base + pBase]     = (pts[pBase] || 0) - gvx * backTime;
          gh[base + pBase + 1] = (pts[pBase + 1] || 0) - gvy * backTime;
          gh[base + pBase + 2] = gvx;
          gh[base + pBase + 3] = gvy;
          if (gu[q].skin) {
            skinL = Math.min(skinL, gh[base + pBase]); skinR = Math.max(skinR, gh[base + pBase]);
            skinT = Math.min(skinT, gh[base + pBase + 1]); skinB = Math.max(skinB, gh[base + pBase + 1]);
          }
        }
        if (gu[q].skin) {
          // Bounds enclose the uploaded substep pose, including local
          // velocity deformation, so skin queries need no legacy 4px pad.
          gh[GS_META_BASE + q * 8] = (skinL + skinR) * 0.5;
          gh[GS_META_BASE + q * 8 + 1] = (skinT + skinB) * 0.5;
          gh[GS_META_BASE + q * 8 + 2] = (skinR - skinL) * 0.5 + 0.01;
          gh[GS_META_BASE + q * 8 + 3] = (skinB - skinT) * 0.5 + 0.01;
          if (gu[q].convex && backTime > 0) {
            // Differential face velocities can make an earlier pose concave.
            for (var cv = 0; cv < ptN; cv++) {
              var ca = base + ((cv + ptN - 1) % ptN) * 4, cb = base + cv * 4, cc = base + ((cv + 1) % ptN) * 4;
              var cross = (gh[cb] - gh[ca]) * (gh[cc + 1] - gh[cb + 1]) - (gh[cb + 1] - gh[ca + 1]) * (gh[cc] - gh[cb]);
              if (gu[q].convex * cross <= 1e-4) { gh[GS_META_BASE + q * 8 + 4] = 2; break; }
            }
          }
        }
      }
      // counts vec4 — lanes 8-11: (nozzleCount, explosionCount, playerVx, playerVy).
      gh[8] = nozN;
      gh[9] = exN;
      // v24.125 — rig velocity (counts.zw) for the silhouette coupling in
      // gridWake: the kernel speed-gates the plow eject from it AND pins
      // in-silhouette cells to the hull velocity when static (rigid
      // boundary). edit² sluice.js 070 liquidApplyPlayerGridWake.
      if (pl && pl.active) {
        gh[10] = pl.vx || 0;
        gh[11] = pl.vy || 0;
      }
      }
      instance.queue.writeBuffer(bufs[slot], 0, gh, 0, usedLanes);
    }
  }

  /* ---- Per-material property table (material-id generalization) ------
   * Index = material id: 0 water, 1 oil (lava/acid/mud/glowmilk become rows
   * 2..5 in the staged refactor). Each row holds the per-material physics
   * constants that USED to be water/oil scalar pairs; writeSimParams sources
   * the SimParams lanes from it, so adding a liquid is adding a row instead of
   * editing the packer. Mirrors sluice.js LIQUID_MATS (the edit² lockstep);
   * at the default water/oil values the SimParams bytes are unchanged, so the
   * boot self-tests still pass with the same diffs. The N-material weighted
   * cell blend that consumes the rest of each row lands in the next step.
   * -------------------------------------------------------------------- */
  var LIQUID_MATS = [
    { name: 'water',
      gravity: LIQUID_GRAVITY,         pressureStiff: LIQUID_PRESSURE_STIFF,
      aerBlur: LIQUID_AERATION_BLUR,   aerDamp: LIQUID_AERATION_DAMP,
      wallBounceIn: LIQUID_WALL_BOUNCE_IN, wallBounceEdge: LIQUID_WALL_BOUNCE_EDGE,
      floorFriction: LIQUID_FLOOR_FRICTION, wallFriction: LIQUID_WALL_FRICTION,
      motionScale: LIQUID_WATER_MOTION_SCALE, damping: LIQUID_DAMPING,
      aerThreshold: LIQUID_AERATION_THRESHOLD, aerCoeff: LIQUID_AERATION_COEFF,
      bounce: LIQUID_BOUNCE_WATER },
    { name: 'oil',
      gravity: LIQUID_OIL_GRAVITY,     pressureStiff: LIQUID_OIL_PRESSURE_STIFF,
      aerBlur: LIQUID_OIL_AERATION_BLUR, aerDamp: LIQUID_OIL_AERATION_DAMP,
      wallBounceIn: LIQUID_OIL_WALL_BOUNCE_IN, wallBounceEdge: LIQUID_OIL_WALL_BOUNCE_EDGE,
      floorFriction: LIQUID_OIL_FLOOR_FRICTION, wallFriction: LIQUID_OIL_WALL_FRICTION,
      motionScale: LIQUID_WATER_MOTION_SCALE, damping: LIQUID_OIL_DAMPING,
      aerThreshold: LIQUID_OIL_AERATION_THRESHOLD, aerCoeff: LIQUID_OIL_AERATION_COEFF,
      bounce: LIQUID_BOUNCE_OIL }
  ];

  /* ---- v14.26 — fill + push the SimParams uniform --------------------
   * Pack the module's live fluid-feel physics vars into the 52-lane f32
   * staging array (13 vec4 — see the WGSL_SIM_PARAMS banner for the field
   * map) and writeBuffer it. Called before every kernel that reads `sp`
   * (the live runFrame chain AND each harness run* call), so a setSimParam
   * mutation is picked up on the very next step with no recompile.
   *
   * The lane order MUST match the WGSL SimParams struct exactly:
   *   0-3   grav   : gravity, oilGravity, pressureStiff, oilPressureStiff
   *   4-7   aer    : aerBlur, aerDamp, oilAerBlur, oilAerDamp
   *   8-11  bound  : wallBounceIn, wallBounceEdge, floorFriction, wallFriction
   *   12-15 oilBnd : oilWallBounceIn, oilWallBounceEdge, oilFloorFriction,
   *                  oilWallFriction
   *   16-19 g2pA   : waterMotionScale, damping, oilDamping, aerThreshold
   *   20-23 g2pB   : oilAerThreshold, aerCoeff, oilAerCoeff, calm (v24.145)
   *   24-27 coll   : bounceWater, bounceOil, gridVisc, dbgFlags
   *   28-31 g2pC   : maxVel, burstDamp, burstGateLo, burstGateHi (v24.173)
   *   48-51 quiet  : low-energy viscosity, speed gate, shear gate, support
   *   52-55 turb   : eddy rate, px/s saturation, floorReach, kneeW (v26.54/55)
   * Filled from the same LIQUID_* numbers the WGSL `${...}` literals used
   * before v14.26 — at default values the GPU sees byte-identical input,
   * so the boot self-tests still pass with unchanged diffs.
   * -------------------------------------------------------------------- */
  function writeSimParams(instance, grainDt, creekY) {
    // The synchronous live frame fills this once before opening its encoder.
    // All substeps share these exact values; standalone self-tests still
    // refresh before each stage, including after live tuning changes.
    if (instance.frameEncoder) return;
    var sh = instance.simParamsHost;
    if (!sh) return;
    // v23.x — sourced from the LIQUID_MATS table (water = row 0, oil = row 1)
    // instead of scalar pairs. Lane order unchanged, so the bytes are identical
    // at default values and the self-test diffs do not move.
    var w = LIQUID_MATS[0], o = LIQUID_MATS[1];
    // grav : gravity, oilGravity, pressureStiff, oilPressureStiff
    sh[0]  = w.gravity;        sh[1]  = o.gravity;
    sh[2]  = w.pressureStiff;  sh[3]  = o.pressureStiff;
    // aer : aerBlur, aerDamp, oilAerBlur, oilAerDamp
    sh[4]  = w.aerBlur;        sh[5]  = w.aerDamp;
    sh[6]  = o.aerBlur;        sh[7]  = o.aerDamp;
    // bound (water) : wallBounceIn, wallBounceEdge, floorFriction, wallFriction
    sh[8]  = w.wallBounceIn;   sh[9]  = w.wallBounceEdge;
    sh[10] = w.floorFriction;  sh[11] = w.wallFriction;
    // oilBnd (oil)
    sh[12] = o.wallBounceIn;   sh[13] = o.wallBounceEdge;
    sh[14] = o.floorFriction;  sh[15] = o.wallFriction;
    // g2pA : waterMotionScale, damping, oilDamping, aerThreshold
    sh[16] = w.motionScale;    sh[17] = w.damping;
    sh[18] = o.damping;        sh[19] = w.aerThreshold;
    // g2pB : oilAerThreshold, aerCoeff, oilAerCoeff, calm (v24.145)
    sh[20] = o.aerThreshold;   sh[21] = w.aerCoeff;
    sh[22] = o.aerCoeff;       sh[23] = LIQUID_CALM;
    // coll : bounceWater, bounceOil, gridVisc (v24.115), dbgFlags (v24.120)
    sh[24] = w.bounce;         sh[25] = o.bounce;
    sh[26] = LIQUID_GRID_VISC; sh[27] = LIQUID_DBG_FLAGS;
    // g2pC : maxVel, burstDamp, burstGateLo, burstGateHi (v24.173 Old-Faithful)
    sh[28] = LIQUID_MAX_VEL;        sh[29] = LIQUID_BURST_DAMP;
    sh[30] = LIQUID_BURST_GATE_LO;  sh[31] = LIQUID_BURST_GATE_HI;
    // feel : cohesion, airDrag, pressureMaxDv (v25.41), lipFriction (v25.45)
    sh[32] = LIQUID_COHESION;        sh[33] = LIQUID_AIR_DRAG;
    sh[34] = LIQUID_PRESSURE_MAX_DV; sh[35] = LIQUID_LIP_FRICTION;
    // bathA/B/C : v25.56 BATHHOUSE B1 (docs/game/BATHHOUSE_PLAN.md). Every
    // heat term multiplies by T (0 at ambient), so with BATH_ON = 0 or
    // all-zero heat the kernels are byte-identical and the boot self-tests
    // hold with unchanged diffs (plan decision B-D1).
    sh[36] = LIQUID_BATH_EXCHANGE;  sh[37] = LIQUID_BATH_COOL;
    sh[38] = LIQUID_BATH_BUOY;      sh[39] = LIQUID_BATH_ON;
    sh[40] = LIQUID_BATH_SRC_X0;    sh[41] = LIQUID_BATH_SRC_Y0;
    sh[42] = LIQUID_BATH_SRC_X1;    sh[43] = LIQUID_BATH_SRC_Y1;
    sh[44] = LIQUID_BATH_SRC_T;     sh[45] = LIQUID_BATH_SRC_RATE;
    // lane 46 (bathC.z): ground height for Sluice's outdoor crests.
    // lane 47 (bathC.w): v26.61 vertical-reach strength floor.
    sh[46] = creekY || 0;           sh[47] = LIQUID_REACH_VY;
    // quiet : v26.53 two-scale rest filter. Module boot stays zero; the game
    // and standalone host push their chosen live values afterward.
    sh[48] = LIQUID_QUIET_VISC;  sh[49] = LIQUID_QUIET_SPEED;
    sh[50] = LIQUID_QUIET_SHEAR; sh[51] = LIQUID_QUIET_DRAG;
    // turb : v26.54 eddy dissipation + graded floor boundary layer +
    // v26.55 knee hinge. Module boot stays zero (self-tests
    // byte-identical); shipping hosts push their live values afterward.
    sh[52] = LIQUID_TURB_VISC;   sh[53] = LIQUID_TURB_REF;
    sh[54] = LIQUID_FLOOR_REACH; sh[55] = LIQUID_KNEE_W;
    // local : v26.63 per-cell calm field mode (0 = legacy global scalar,
    // byte-exact; hosts push 1 after the boot self-tests).
    sh[56] = LIQUID_CALM_LOCAL;  sh[57] = LIQUID_REACH_FLOOR;
    // Hosts with square tiles keep their original contact model.
    sh[58] = instance.liquid && instance.liquid.ledgeInset ? instance.liquid.ledgeInset() : 0;
    sh[59] = grainDt || 0;
    if (instance.stepScale > 1) {
      // Longer steps: a factor kept per step compounds, a share taken per
      // step adds up, so each acts as strongly per second as before.
      var m = instance.stepScale;
      [5,7,10,11,14,15,16,17,18,29,33,35].forEach(function (lane) { sh[lane] = Math.pow(Math.max(0, sh[lane]), m); });
      [4,6,26,48,51,52].forEach(function (lane) { sh[lane] = 1 - Math.pow(1 - Math.min(0.99, Math.max(0, sh[lane])), m); });
      sh[34] *= m;
    }
    sh.fill(0,60); if(instance.bathBowls)sh.set(instance.bathBowls,60);
    if (instance.bathThermal) sh.set(instance.bathThermal, 80);
    instance.queue.writeBuffer(instance.simParamsBuf, 0, sh);
  }

  // Run the 4 count-sort kernels in one command encoder:
  //   clearCells  -> zero cellCount over the active grid
  //   countCells  -> per particle, cellOf[i] + atomicAdd(cellCount)
  //   prefixSum   -> exclusive scan cellCount -> cellStart (3 passes)
  //   (copy)      -> cellStart -> cellCursor for the scatter
  //   scatter     -> per particle, sortedIdx[atomicAdd(cellCursor)] = i
  // Assumes uploadParticles() + computeGridBounds() already ran.
  // Share one encoder across a live frame, retaining every compute-pass
  // boundary and transfer in order. Standalone stage/self-test calls own
  // their encoders and submit immediately. No dispatch or substep is skipped.
  function liquidEncoder(instance, label) {
    return instance.frameEncoder || instance.device.createCommandEncoder({ label: label });
  }
  function liquidSubmit(instance, enc) {
    if (enc !== instance.frameEncoder) instance.queue.submit([enc.finish()]);
  }

  // Optional sparse kernels keep the original dispatch sequence while they
  // compile, and on devices or drivers that cannot validate the fused layouts.
  function buildSparseGridFusion(instance) {
    if(instance.sparseGridFusionStarted || !instance.sparseCapable || !instance.gridReady || !instance.grid2Ready)return;
    instance.sparseGridFusionStarted=true;
    var dev=instance.device,token={},scopeOpen=false,resetPipeline,clearPipeline;
    instance.sparseGridFusionRequest=token;instance.sparseGridFusionError=null;
    instance.snowIndexResetFusion=null;instance.sparseClearFusion=null;
    instance.sparseGridFusionReady=Promise.resolve(false);
    function failed(error){
      if(instance.sparseGridFusionRequest===token)
        instance.sparseGridFusionError=String(error&&error.message||error).slice(0,240);
      return false;
    }
    function compile(descriptor){
      return dev.createComputePipelineAsync?dev.createComputePipelineAsync(descriptor):Promise.resolve(dev.createComputePipeline(descriptor));
    }
    try {
      dev.pushErrorScope('validation');scopeOpen=true;
    var resetCode=`
@group(0) @binding(0) var<storage,read_write> bitmap:array<atomic<u32>>;
@group(0) @binding(1) var<storage,read_write> blockMeta:array<atomic<u32>>;
@group(0) @binding(2) var<storage,read_write> snow:array<atomic<u32>>;
@compute @workgroup_size(256)
fn main(@builtin(local_invocation_id) id:vec3u){
  if(id.x<${BLOCK_BITMAP_WORDS}u){atomicStore(&bitmap[id.x],0u);}
  if(id.x==0u){
    atomicStore(&blockMeta[0],0u);atomicStore(&blockMeta[1],1u);atomicStore(&blockMeta[2],1u);atomicStore(&blockMeta[3],0u);
    atomicStore(&snow[0],0u);atomicStore(&snow[1],1u);atomicStore(&snow[2],1u);atomicStore(&snow[3],0u);
  }
}`;
      var resetEntries=[0,1,2].map(function(binding){return {binding:binding,visibility:GPUShaderStage.COMPUTE,buffer:{type:'storage'}};});
      var resetBGL=dev.createBindGroupLayout({entries:resetEntries});
      var resetGroup=dev.createBindGroup({layout:resetBGL,entries:[instance.buf.blockBitmap,instance.buf.blockMeta,instance.buf.snowGrainDispatch].map(function(buffer,binding){return {binding:binding,resource:{buffer:buffer}};})});
      resetPipeline=compile({label:'snow.resetIndexAndBitmap',layout:dev.createPipelineLayout({bindGroupLayouts:[resetBGL]}),compute:{module:dev.createShaderModule({code:resetCode}),entryPoint:'main'}});
      var clearGroup=null;
      clearPipeline=Promise.resolve(null);
      // Twelve storage bindings cover count, the ten field buffers (oil also
      // contains snow mass), and the active-block list. Lower limits retain
      // the separate field clears and can still share the index reset.
      if(dev.limits.maxStorageBuffersPerShaderStage>=12 && instance.grid2Pipe.heatClearSparse){
    var code=`
struct Grid {head:vec4u,tail:vec4u};
@group(0) @binding(0) var<uniform> gp:Grid;
@group(0) @binding(1) var<storage,read> blocks:array<u32>;
@group(0) @binding(2) var<storage,read_write> count:array<atomic<u32>>;
@group(0) @binding(3) var<storage,read_write> mass:array<atomic<i32>>;
@group(0) @binding(4) var<storage,read_write> oil:array<atomic<i32>>;
@group(0) @binding(5) var<storage,read_write> aeration:array<atomic<i32>>;
@group(0) @binding(6) var<storage,read_write> vx:array<atomic<i32>>;
@group(0) @binding(7) var<storage,read_write> vy:array<atomic<i32>>;
@group(0) @binding(8) var<storage,read_write> dvx:array<atomic<i32>>;
@group(0) @binding(9) var<storage,read_write> dvy:array<atomic<i32>>;
@group(0) @binding(10) var<storage,read_write> velx:array<f32>;
@group(0) @binding(11) var<storage,read_write> vely:array<f32>;
@group(0) @binding(12) var<storage,read_write> heat:array<atomic<i32>>;
@compute @workgroup_size(256)
fn main(@builtin(local_invocation_id) lid:vec3u,@builtin(workgroup_id) wid:vec3u){
  let blk=blocks[wid.x];if(blk==0xffffffffu){return;}let bw=gp.head.y>>4u;
  let i=((blk/bw)*16u+(lid.x>>4u))*gp.head.y+(blk%bw)*16u+(lid.x&15u);
  atomicStore(&count[i],0u);
  if(i>=gp.tail.y){return;}
  atomicStore(&mass[i],0);atomicStore(&oil[i],0);atomicStore(&oil[i+${GRID_MAX_CELLS}u],0);
  atomicStore(&aeration[i],0);atomicStore(&vx[i],0);atomicStore(&vy[i],0);
  atomicStore(&dvx[i],0);atomicStore(&dvy[i],0);velx[i]=0.;vely[i]=0.;atomicStore(&heat[i],0);
}`;
        var entries=[{binding:0,visibility:GPUShaderStage.COMPUTE,buffer:{type:'uniform'}}];
        for(var b=1;b<=12;b++)entries.push({binding:b,visibility:GPUShaderStage.COMPUTE,buffer:{type:b===1?'read-only-storage':'storage'}});
        var bgl=dev.createBindGroupLayout({entries:entries});
        var buffers=[instance.paramsBuf,instance.buf.blockList,instance.buf.cellCount,instance.buf.cellMass,instance.buf.cellOilMass,instance.buf.cellAeration,instance.buf.cellVX,instance.buf.cellVY,instance.buf.cellDVX,instance.buf.cellDVY,instance.buf.cellVelX,instance.buf.cellVelY,instance.buf.cellHeat];
        clearGroup=dev.createBindGroup({layout:bgl,entries:buffers.map(function(buffer,binding){return {binding:binding,resource:{buffer:buffer}};})});
        clearPipeline=compile({label:'liquid.clearAllSparse',layout:dev.createPipelineLayout({bindGroupLayouts:[bgl]}),compute:{module:dev.createShaderModule({code:code}),entryPoint:'main'}});
      }
      var validation=dev.popErrorScope();scopeOpen=false;
      instance.sparseGridFusionReady=Promise.all([resetPipeline,clearPipeline,validation]).then(function(results){
        if(results[2])return failed(results[2]);
        if(instance.sparseGridFusionRequest!==token || instance.device!==dev)return false;
        instance.snowIndexResetFusion={pipeline:results[0],group:resetGroup};
        if(results[1])instance.sparseClearFusion={pipeline:results[1],group:clearGroup};
        return true;
      }).catch(failed);
    }catch(error){
      if(resetPipeline&&resetPipeline.catch)resetPipeline.catch(function(){});
      if(clearPipeline&&clearPipeline.catch)clearPipeline.catch(function(){});
      if(scopeOpen)dev.popErrorScope().catch(function(){});
      failed(error);
    }
  }

  function buildGrid(instance, clearPrev, snowOnly, marksOnly) {
    if (!instance.gridReady) return;
    var g = instance.grid;
    if (!g || g.cells <= 0) return;
    var count = instance.uploadedCount | 0;
    var dev = instance.device;
    var P = instance.pipe;
    var toyGrid = instance.toyNativeExtension && instance.toyNativeExtension.ready ? instance.toyNativeExtension.grid : null;

    /* ---- v15.0 SPARSE build ------------------------------------------
     * Two compute passes + one 16-byte copy, zero full-grid dispatches:
     *   A: [deferred clear of the PREVIOUS sub-step's active blocks] ->
     *      bitmapReset(1 wg) -> countCells+mark(particles) ->
     *      blockCompact(1 wg, writes the args blockMeta)
     *   copy blockMeta -> blockDispatch (the grid bind group exposes blockMeta
     *      as writable storage, so the indirect source uses a separate buffer)
     *   B: scanLocal/scanBlocks/scanAdd over the ACTIVE blocks only
     *      (indirect; scanAdd also seeds cellCursor, retiring the dense
     *      cellStart->cellCursor copy) -> scatter(particles).
     * Relies on the global-zero invariant for cellCount (no clear pass):
     * within a frame, sub-step N's dirt is cleared here at the head of
     * sub-step N+1 (clearPrev — same grid mapping, prev args still in
     * blockDispatch/blockList); the LAST sub-step's dirt is cleared by
     * runFrame's end-of-frame runSparseEndClear, BEFORE the mapping can
     * change. denseClearAll covers seeds/handoffs/harness runs.
     * ------------------------------------------------------------------ */
    if (useSparse(instance)) {
      buildSparseGridFusion(instance);
      var encS = liquidEncoder(instance, 'liquid.buildGridSparse');
      var partGroupsS = Math.max(1, Math.ceil(count / WG));
      // Pass A — [deferred prev clear] + mark + compact.
      var cpA = encS.beginComputePass({ label: 'liquid.gridSparseMark' });
      if(clearPrev && instance.sparseClearFusion && (!instance.frameEncoder || !instance.frameSparseFieldsClear)) {
        cpA.setPipeline(instance.sparseClearFusion.pipeline);cpA.setBindGroup(0,instance.sparseClearFusion.group);
        dispatchBlocks(instance, cpA);
        if(instance.frameEncoder)instance.frameSparseFieldsClear=true;
      }else if (clearPrev) {
        cpA.setPipeline(P.clearCountSparse);
        cpA.setBindGroup(0, instance.bg.grid);
        dispatchBlocks(instance, cpA);
        // Snow index/contact passes leave liquid fields untouched. Only a
        // later P2G/grid2 write invalidates their earlier zeroing.
        if (!instance.frameEncoder || !instance.frameSparseFieldsClear) {
          cpA.setPipeline(instance.p2gPipe.clearSparse);
          cpA.setBindGroup(0, instance.p2gBG);
          dispatchBlocks(instance, cpA);
          cpA.setPipeline(instance.grid2Pipe.clearGrid2Sparse);
          cpA.setBindGroup(0, instance.gridUpdateBG);
          dispatchBlocks(instance, cpA);
          // v25.56 BATH B1: pressure-layout share (cellHeat).
          if (instance.grid2Pipe.heatClearSparse) {
            cpA.setPipeline(instance.grid2Pipe.heatClearSparse);
            cpA.setBindGroup(0, instance.pressureBG);
            dispatchBlocks(instance, cpA);
          }
          if (instance.frameEncoder) instance.frameSparseFieldsClear = true;
        }
      }
      cpA.setBindGroup(0, instance.bg.grid);
      if(snowOnly && instance.snowIndexResetFusion) {
        cpA.setPipeline(instance.snowIndexResetFusion.pipeline);cpA.setBindGroup(0,instance.snowIndexResetFusion.group);cpA.dispatchWorkgroups(1);
        cpA.setBindGroup(0,instance.bg.grid);
      }else {
      if (snowOnly) {
        cpA.setPipeline(P.resetSnowDispatch);
        cpA.setBindGroup(0, instance.bg.snowCount);
        cpA.dispatchWorkgroups(1);
        cpA.setBindGroup(0, instance.bg.grid);
      }
      cpA.setPipeline(P.bitmapReset);
      cpA.dispatchWorkgroups(1);
      }
      if (count > 0) {
        cpA.setPipeline(snowOnly ? P.countSnowMark : toyGrid ? toyGrid.mark.pipeline : P.countCellsMark);
        cpA.setBindGroup(0, snowOnly ? instance.bg.snowCount : toyGrid ? toyGrid.mark.group : instance.bg.grid);
        cpA.dispatchWorkgroups(partGroupsS);
        cpA.setBindGroup(0, instance.bg.grid);
      }
      cpA.setPipeline(P.blockCompact);
      cpA.dispatchWorkgroups(1);
      cpA.end();
      // Publish arguments to a separate INDIRECT buffer. Compute usage is
      // scoped per dispatch; this grid bind group still exposes blockMeta as
      // writable storage while the indirect dispatch consumes these arguments.
      encS.copyBufferToBuffer(instance.buf.blockMeta, 0,
                              instance.buf.blockDispatch, 0, 16);
      if (marksOnly) { liquidSubmit(instance, encS); return; }
      // Pass B — the sparse count-sort scan + scatter, sized by the GPU.
      var cpS = encS.beginComputePass({ label: 'liquid.gridSparseScan' });
      cpS.setBindGroup(0, instance.bg.grid);
      cpS.setPipeline(P.scanLocalSparse);
      cpS.dispatchWorkgroupsIndirect(instance.buf.blockDispatch, 0);
      cpS.setPipeline(P.scanBlocksSparse);
      cpS.dispatchWorkgroups(1);
      cpS.setPipeline(P.scanAddSparse);
      dispatchBlocks(instance, cpS);
      if (count > 0) {
        cpS.setPipeline(snowOnly ? P.scatterSnow : toyGrid ? toyGrid.scatter.pipeline : P.scatter);
        if (!snowOnly && toyGrid) cpS.setBindGroup(0, toyGrid.scatter.group);
        cpS.dispatchWorkgroups(partGroupsS);
      }
      cpS.end();
      liquidSubmit(instance, encS);
      instance.snowGridOnly = !!snowOnly;
      return;
    }

    var enc = liquidEncoder(instance, 'liquid.buildGrid');

    var cellGroups  = Math.ceil(g.cells / WG);
    var partGroups  = Math.max(1, Math.ceil(count / WG));
    var blockGroups = Math.ceil(g.cells / WG);   // == scan blocks in use

    var cp = enc.beginComputePass({ label: 'liquid.grid' });

    if (snowOnly) {
      cp.setPipeline(P.resetSnowDispatch);
      cp.setBindGroup(0, instance.bg.snowCount);
      cp.dispatchWorkgroups(1);
    }

    // 1. clearCells — zero cellCount[0 .. cells).
    cp.setPipeline(P.clearCells);
    cp.setBindGroup(0, instance.bg.grid);
    cp.dispatchWorkgroups(cellGroups);

    if (count > 0) {
      // 2. countCells — per particle: cellOf + atomicAdd(cellCount).
      cp.setPipeline(snowOnly ? P.countSnow : toyGrid ? toyGrid.count.pipeline : P.countCells);
      cp.setBindGroup(0, snowOnly ? instance.bg.snowCount : toyGrid ? toyGrid.count.group : instance.bg.grid);
      cp.dispatchWorkgroups(partGroups);
    }

    // 3a. prefixSum pass A — per-workgroup local scan of cellCount into
    //     cellStart, plus each workgroup's total into blockSums.
    cp.setPipeline(P.scanLocal);
    cp.setBindGroup(0, instance.bg.grid);
    cp.dispatchWorkgroups(blockGroups);

    // 3b. prefixSum pass B — a single workgroup exclusive-scans the
    //     blockSums array in place (<= 4096 entries).
    cp.setPipeline(P.scanBlocks);
    cp.setBindGroup(0, instance.bg.grid);
    cp.dispatchWorkgroups(1);

    // 3c. prefixSum pass C — add each block's scanned base back onto
    //     its cellStart segment, yielding the global exclusive scan.
    cp.setPipeline(P.scanAdd);
    cp.setBindGroup(0, instance.bg.grid);
    cp.dispatchWorkgroups(blockGroups);

    cp.end();

    // 4a. copy cellStart -> cellCursor (the scatter consumes a mutable
    //     copy; cellStart itself must survive for the P2G/G2P walks).
    enc.copyBufferToBuffer(instance.buf.cellStart, 0,
                           instance.buf.cellCursor, 0, g.cells * 4);

    if (count > 0) {
      // 4b. scatter — per particle: slot = atomicAdd(cellCursor[cell]);
      //     sortedIdx[slot] = i.
      var cp2 = enc.beginComputePass({ label: 'liquid.scatter' });
      cp2.setPipeline(snowOnly ? P.scatterSnow : toyGrid ? toyGrid.scatter.pipeline : P.scatter);
      cp2.setBindGroup(0, !snowOnly && toyGrid ? toyGrid.scatter.group : instance.bg.grid);
      cp2.dispatchWorkgroups(partGroups);
      cp2.end();
    }

    liquidSubmit(instance, enc);
    instance.snowGridOnly = !!snowOnly;
  }

  // Debug only: copy a storage buffer back to the CPU via a transient
  // MAP_READ buffer. Returns a Promise<ArrayBuffer>. The shipped hot
  // path never reads back — this is for stage verification.
  function readbackBuffer(instance, srcBuf, byteLen, byteOffset) {
    var dev = instance.device;
    var rb = dev.createBuffer({
      label: 'liquid.readback',
      size: byteLen,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST
    });
    var enc = dev.createCommandEncoder();
    enc.copyBufferToBuffer(srcBuf, byteOffset || 0, rb, 0, byteLen);
    instance.queue.submit([enc.finish()]);
    return rb.mapAsync(GPUMapMode.READ).then(function () {
      var copy = rb.getMappedRange().slice(0);
      rb.unmap();
      rb.destroy();
      return copy;
    });
  }

  // Stage 1 verification: upload the live CPU particle state, read the
  // pos + flag buffers back, unpack, and diff against the CPU arrays.
  // A clean round-trip proves the buffer layout + pack/unpack indexing.
  function runStage1SelfTest(instance) {
    var L = instance.liquid;
    if (!L) {
      try { console.log('LiquidWGPU Stage 1: no liquid arrays wired — buffers built, self-test skipped.'); } catch (_) {}
      return;
    }
    var count = uploadParticles(instance);
    if (count === 0) {
      try { console.log('LiquidWGPU Stage 1: 0 live particles — buffers built, self-test deferred.'); } catch (_) {}
      return;
    }
    // Snapshot the CPU arrays at the instant of upload. The CPU MPM
    // solver keeps mutating them every frame and the GPU readback
    // resolves asynchronously, so the diff must be against this frozen
    // copy — not the live (already-moved) arrays.
    var a = L.arrays;
    var snap = {
      x: a.x.slice(0, count), y: a.y.slice(0, count),
      vx: a.vx.slice(0, count), vy: a.vy.slice(0, count),
      type: a.type.slice(0, count), sleeping: a.sleeping.slice(0, count),
      frozen: a.frozen.slice(0, count), restFrames: a.restFrames.slice(0, count)
    };
    Promise.all([
      readbackBuffer(instance, instance.buf.pos,  count * 16),
      readbackBuffer(instance, instance.buf.flag, count * 4)
    ]).then(function (res) {
      var pos = new Float32Array(res[0]);
      var flag = new Uint32Array(res[1]);
      var maxPosDiff = 0, flagFails = 0;
      for (var i = 0; i < count; i++) {
        var p = i * 4;
        var d0 = Math.abs(pos[p] - snap.x[i]);
        var d1 = Math.abs(pos[p + 1] - snap.y[i]);
        var d2 = Math.abs(pos[p + 2] - snap.vx[i]);
        var d3 = Math.abs(pos[p + 3] - snap.vy[i]);
        if (d0 > maxPosDiff) maxPosDiff = d0;
        if (d1 > maxPosDiff) maxPosDiff = d1;
        if (d2 > maxPosDiff) maxPosDiff = d2;
        if (d3 > maxPosDiff) maxPosDiff = d3;
        var f = flag[i];
        if (((f & 3) | ((f >> 4) & 4)) !== snap.type[i] ||
            ((f >> 4) & 1) !== snap.sleeping[i] ||
            ((f >> 5) & 1) !== snap.frozen[i] ||
            ((f >> 8) & 0xffff) !== snap.restFrames[i]) flagFails++;
      }
      var ok = maxPosDiff < 1e-3 && flagFails === 0;
      try {
        console.log('LiquidWGPU Stage 1: round-trip ' + (ok ? 'OK' : 'FAIL') +
          ' — ' + count + ' particles, maxPosDiff=' + maxPosDiff.toExponential(2) +
          ', flagFails=' + flagFails);
      } catch (_) {}
    }).catch(function (e) {
      try { console.log('LiquidWGPU Stage 1: self-test error — ' + ((e && e.message) || e)); } catch (_) {}
    });
  }

  // Stage 2 verification: upload the live particle state, build the GPU
  // spatial grid, then read cellCount + cellStart + sortedIdx back and
  // diff against a CPU reference count-sort over the SAME snapshot.
  //
  // What it proves:
  //   - countCells lands every particle in the right flat cell index.
  //   - prefixSum produces exact exclusive offsets (cellStart).
  //   - scatter fills sortedIdx as a stable per-cell grouping.
  //
  // Snapshot discipline: the CPU MPM solver mutates the arrays every
  // frame and the GPU readback is async, so the reference is computed
  // over a frozen copy taken at upload time — never the live arrays.
  function runStage2SelfTest(instance) {
    var L = instance.liquid;
    if (!L) {
      try { console.log('LiquidWGPU Stage 2: no liquid arrays wired — grid built, self-test skipped.'); } catch (_) {}
      return;
    }
    var count = uploadParticles(instance);
    if (count === 0) {
      try { console.log('LiquidWGPU Stage 2: 0 live particles — grid self-test deferred.'); } catch (_) {}
      return;
    }
    // Freeze positions BEFORE building the grid / before any further
    // CPU sim step can move them.
    var a = L.arrays;
    var snapX = a.x.slice(0, count);
    var snapY = a.y.slice(0, count);

    // GPU: bounds from the same snapshot, then the 4-kernel build.
    computeGridBounds(instance, count);
    var g = instance.grid;
    buildGrid(instance);

    // CPU reference count-sort over the frozen snapshot.
    var cells = g.cells;
    var inv = 1 / instance.cellSize;
    var refCount = new Uint32Array(cells);
    var refCellOf = new Uint32Array(count);
    var i, c;
    for (i = 0; i < count; i++) {
      var cx = Math.floor(snapX[i] * inv) - g.originX;
      var cy = Math.floor(snapY[i] * inv) - g.originY;
      if (cx < 0) cx = 0; if (cx >= g.w) cx = g.w - 1;
      if (cy < 0) cy = 0; if (cy >= g.h) cy = g.h - 1;
      c = cy * g.w + cx;
      refCellOf[i] = c;
      refCount[c]++;
    }
    var refStart = new Uint32Array(cells);
    var acc = 0;
    for (c = 0; c < cells; c++) { refStart[c] = acc; acc += refCount[c]; }
    var refSorted = new Uint32Array(count);
    var cursor = refStart.slice(0);
    for (i = 0; i < count; i++) {
      c = refCellOf[i];
      refSorted[cursor[c]++] = i;
    }
    var nonEmpty = 0;
    for (c = 0; c < cells; c++) { if (refCount[c] > 0) nonEmpty++; }

    Promise.all([
      readbackBuffer(instance, instance.buf.cellCount, cells * 4),
      readbackBuffer(instance, instance.buf.cellStart, cells * 4),
      readbackBuffer(instance, instance.buf.sortedIdx, count * 4)
    ]).then(function (res) {
      var gpuCount  = new Uint32Array(res[0]);
      var gpuStart  = new Uint32Array(res[1]);
      var gpuSorted = new Uint32Array(res[2]);
      var fail = '';

      // (a) per-cell count must match exactly.
      var countMismatch = 0, firstCountCell = -1;
      for (var k = 0; k < cells; k++) {
        if (gpuCount[k] !== refCount[k]) {
          countMismatch++;
          if (firstCountCell < 0) firstCountCell = k;
        }
      }
      if (countMismatch) {
        fail = 'cellCount mismatch in ' + countMismatch + ' cells (first cell ' +
          firstCountCell + ': gpu=' + gpuCount[firstCountCell] +
          ' ref=' + refCount[firstCountCell] + ')';
      }

      // (b)+(c) v15.0 — under the sparse grid, cellStart is an exclusive
      // scan in ACTIVE-BLOCK compaction order, not the dense row-major
      // order the CPU reference computes, so the offset VALUES are not
      // comparable (they were never load-bearing). What every consumer
      // (scatter, declump's neighbour walks) relies on is the count-sort
      // CONTRACT, which is what is verified now, driven by the GPU's own
      // offsets: each cell's segment [start, start+count) must stay inside
      // [0, totalBinned), never overlap another cell's segment, and hold
      // exactly that cell's particles (order-free — the scatter races
      // within a cell on both paths). The same check passes for the dense
      // path, whose offsets also satisfy the contract.
      if (!fail) {
        var total = 0;
        for (var t = 0; t < cells; t++) { total += refCount[t]; }
        var slotSeen = new Uint8Array(total);
        var sortMismatch = 0, firstSortCell = -1;
        for (var cc = 0; cc < cells && sortMismatch === 0; cc++) {
          var n = refCount[cc];
          if (n === 0) continue;
          var base = gpuStart[cc];
          var bad = false;
          if (base + n > total) {
            bad = true;   // segment escapes the binned range
          } else {
            var seen = {};
            for (var j = 0; j < n; j++) {
              if (slotSeen[base + j]) { bad = true; break; }   // overlap
              slotSeen[base + j] = 1;
              var idx = gpuSorted[base + j];
              if (idx >= count || refCellOf[idx] !== cc || seen[idx]) { bad = true; break; }
              seen[idx] = 1;
            }
          }
          if (bad) { sortMismatch++; firstSortCell = cc; }
        }
        if (sortMismatch) {
          fail = 'sortedIdx segment contract broken for cell ' + firstSortCell;
        }
      }

      if (fail) {
        try {
          console.log('LiquidWGPU Stage 2: grid FAIL — ' + fail +
            ' (' + count + ' particles, grid ' + g.w + 'x' + g.h + ').');
        } catch (_) {}
      } else {
        try {
          console.log('LiquidWGPU Stage 2: grid OK — ' + count +
            ' particles, ' + nonEmpty + ' non-empty cells.');
        } catch (_) {}
      }
    }).catch(function (e) {
      try { console.log('LiquidWGPU Stage 2: self-test error — ' + ((e && e.message) || e)); } catch (_) {}
    });
  }

  /* ---- Stage 3 verification — P2G --------------------------------------
   * Upload the live particle state, build the grid, run clear+P2G+
   * normalize on the GPU, read cellMass/cellVX/cellVY/cellAeration back
   * and diff against a compact CPU re-implementation of liquidP2G over
   * the SAME frozen snapshot.
   *
   * What it proves:
   *   - the 3x3 quadratic-B-spline weights + base-cell math are right.
   *   - the APIC affine correction (per-corner momentum) is faithful.
   *   - the fixed-point i32 atomic scatter round-trips within quantum.
   *   - mass conservation: every non-frozen particle's 9 weights sum to
   *     1, so sum(cellMass) ~= awake-particle count.
   *
   * Snapshot discipline: the CPU MPM solver mutates the arrays every
   * frame and the readback is async — the reference runs over a copy
   * frozen at upload time, never the live arrays.
   * -------------------------------------------------------------------- */
  function runStage3SelfTest(instance) {
    var L = instance.liquid;
    if (!L) {
      try { console.log('LiquidWGPU Stage 3: no liquid arrays wired — P2G kernels built, self-test skipped.'); } catch (_) {}
      return;
    }
    var count = uploadParticles(instance);
    if (count === 0) {
      try { console.log('LiquidWGPU Stage 3: 0 live particles — P2G self-test deferred.'); } catch (_) {}
      return;
    }
    // Freeze every input liquidP2G reads, BEFORE any further CPU step.
    var a = L.arrays;
    var snap = {
      x: a.x.slice(0, count),     y: a.y.slice(0, count),
      vx: a.vx.slice(0, count),   vy: a.vy.slice(0, count),
      g00: a.g00.slice(0, count), g01: a.g01.slice(0, count),
      g10: a.g10.slice(0, count), g11: a.g11.slice(0, count),
      aeration: a.aeration.slice(0, count),
      type: a.type.slice(0, count), frozen: a.frozen.slice(0, count)
    };

    // GPU: grid bounds (with the Stage-3 stencil margin) from the same
    // snapshot, build the count-sort grid, then clear+scatter+normalize.
    computeGridBounds(instance, count);
    var g = instance.grid;
    buildGrid(instance);
    runP2G(instance);

    // ---- CPU reference — a bit-faithful re-implementation of the P2G ----
    // kernels over the snapshot, on the SAME dense grid the GPU indexes
    // (flat = (gy-oy)*gridW + (gx-ox); the 1-cell margin keeps the full
    // 3x3 stencil of every non-frozen particle inside [0, cells)).
    //
    // Two faithfulness rules, both load-bearing:
    //  1. f32 arithmetic — the WGSL kernel works in f32 and JS numbers
    //     are f64. A plain f64 reference can land floor(lx) on the wrong
    //     side of an integer boundary, shifting a particle's whole 3x3
    //     stencil one cell over. So every op is wrapped in Math.fround
    //     (== a WGSL f32 op) and stepDt/invCell come from the uniform's
    //     f32 lanes — the exact bits the GPU reads.
    //  2. fixed-point accumulation — the GPU accumulates i32
    //     atomicAdd(encodeFx(v)); summing raw f64 weights instead and
    //     diffing afterwards lets quantization leak. In particular a
    //     cell whose mass quantizes to 0 must take the same
    //     normalize branch on both sides. So the reference accumulates
    //     into Int32Array fixed-point cells with enc()==encodeFx and
    //     runs the identical mass>0 normalize. The diff is then pure
    //     round() tie noise (~0).
    var fr = Math.fround;
    var FX = FIXED_SCALE;
    // == WGSL encodeFx: i32(round(v * FIXED_SCALE)). The multiply is an
    // f32 op (fr); round() ties differ from WGSL's round-half-to-even
    // only on an exact N.5, where the gap is one 2^-20 unit — far under
    // the self-test tolerance. `| 0` wraps to i32 like the GPU atomic.
    function enc(v) { return Math.round(fr(v * FX)) | 0; }
    var cells = g.cells;
    var inv = instance.paramsHostF[7];   // f32 invCell — same as GPU
    var dt = instance.paramsHostF[6];    // f32 stepDt  — same as GPU
    var ox = g.originX, oy = g.originY, gw = g.w;
    // Fixed-point cell accumulators — mirror the GPU's atomic<i32>.
    var refMassFx = new Int32Array(cells);
    var refSnowFx = new Int32Array(cells);
    var refAerFx  = new Int32Array(cells);
    var refVXFx   = new Int32Array(cells);
    var refVYFx   = new Int32Array(cells);
    var awake = 0;
    var i;
    for (i = 0; i < count; i++) {
      if (snap.frozen[i] || snap.type[i] === 5) continue;
      awake++;
      var lx = fr(fr(snap.x[i]) * inv);
      var ly = fr(fr(snap.y[i]) * inv);
      var pvx = fr(fr(fr(snap.vx[i]) * dt) * inv);
      var pvy = fr(fr(fr(snap.vy[i]) * dt) * inv);
      var gx = Math.floor(lx);
      var gy = Math.floor(ly);
      var dx = fr(fr(fr(gx) + 0.5) - lx);
      var dy = fr(fr(fr(gy) + 0.5) - ly);
      var wx0 = fr(fr(fr(dx + 0.5) * fr(dx + 0.5)) * 0.5);
      var wx1 = fr(0.75 - fr(dx * dx));
      var wx2 = fr(fr(fr(dx - 0.5) * fr(dx - 0.5)) * 0.5);
      var wy0 = fr(fr(fr(dy + 0.5) * fr(dy + 0.5)) * 0.5);
      var wy1 = fr(0.75 - fr(dy * dy));
      var wy2 = fr(fr(fr(dy - 0.5) * fr(dy - 0.5)) * 0.5);
      var g00 = fr(snap.g00[i]), g01 = fr(snap.g01[i]),
          g10 = fr(snap.g10[i]), g11 = fr(snap.g11[i]);
      var cvx = fr(fr(pvx + fr(g00 * dx)) + fr(g01 * dy));
      var cvy = fr(fr(pvy + fr(g10 * dx)) + fr(g11 * dy));
      var aer = fr(snap.aeration[i]);
      var bx = gx - ox, by = gy - oy;
      // Each stencil corner: dense cell index + (mass weight, the
      // affine-corrected corner velocity for momentum). The corner
      // velocities expand the CPU literals; each add is an f32 op.
      var corner = [
        [(by - 1) * gw + bx - 1, fr(wx0 * wy0), fr(fr(cvx - g00) - g01), fr(fr(cvy - g10) - g11)],
        [(by - 1) * gw + bx,     fr(wx1 * wy0), fr(cvx - g01),           fr(cvy - g11)],
        [(by - 1) * gw + bx + 1, fr(wx2 * wy0), fr(fr(cvx + g00) - g01), fr(fr(cvy + g10) - g11)],
        [ by      * gw + bx - 1, fr(wx0 * wy1), fr(cvx - g00),           fr(cvy - g10)],
        [ by      * gw + bx,     fr(wx1 * wy1), cvx,                     cvy],
        [ by      * gw + bx + 1, fr(wx2 * wy1), fr(cvx + g00),           fr(cvy + g10)],
        [(by + 1) * gw + bx - 1, fr(wx0 * wy2), fr(fr(cvx - g00) + g01), fr(fr(cvy - g10) + g11)],
        [(by + 1) * gw + bx,     fr(wx1 * wy2), fr(cvx + g01),           fr(cvy + g11)],
        [(by + 1) * gw + bx + 1, fr(wx2 * wy2), fr(fr(cvx + g00) + g01), fr(fr(cvy + g10) + g11)]
      ];
      for (var s = 0; s < 9; s++) {
        var c = corner[s][0];
        if (c < 0 || c >= cells) continue;   // strays — GPU drops too
        var w = corner[s][1];
        // Mirror the GPU splat(): quantize each term then i32-add.
        refMassFx[c] += enc(w);
        if (snap.type[i] === 5) refSnowFx[c] += enc(w);
        refAerFx[c]  += enc(fr(w * aer));
        refVXFx[c]   += enc(fr(w * corner[s][2]));
        refVYFx[c]   += enc(fr(w * corner[s][3]));
      }
    }
    // Mass-normalize aeration — bit-mirror the p2gNormalize kernel:
    // decode mass + aeration from fixed-point (f32 ops, matching the
    // WGSL f32(atomicLoad(...)) / FIXED_SCALE), and only when the
    // decoded mass is > 0 re-encode aeration/mass in place.
    for (var ci = 0; ci < cells; ci++) {
      var cm = fr(fr(refMassFx[ci]) / FX);
      if (cm > 0) {
        var ca = fr(fr(refAerFx[ci]) / FX);
        refAerFx[ci] = enc(fr(ca / cm));
      }
    }
    // Decoded reference fields for the diff (same units as the GPU
    // decode below) + the decoded grid-total mass for the OK log.
    var refMass = new Float64Array(cells);
    var refAer  = new Float64Array(cells);
    var refVX   = new Float64Array(cells);
    var refVY   = new Float64Array(cells);
    var refTotalMass = 0;
    for (ci = 0; ci < cells; ci++) {
      refMass[ci] = refMassFx[ci] / FX;
      refAer[ci]  = refAerFx[ci] / FX;
      refVX[ci]   = refVXFx[ci] / FX;
      refVY[ci]   = refVYFx[ci] / FX;
      refTotalMass += refMass[ci];
    }

    Promise.all([
      readbackBuffer(instance, instance.buf.cellMass,     cells * 4),
      readbackBuffer(instance, instance.buf.cellVX,       cells * 4),
      readbackBuffer(instance, instance.buf.cellVY,       cells * 4),
      readbackBuffer(instance, instance.buf.cellAeration, cells * 4),
      readbackBuffer(instance, instance.buf.cellOilMass, cells * 4, GRID_MAX_CELLS * 4)
    ]).then(function (res) {
      var gm = new Int32Array(res[0]);
      var gvx = new Int32Array(res[1]);
      var gvy = new Int32Array(res[2]);
      var ga = new Int32Array(res[3]);
      var gs = new Int32Array(res[4]);
      var dec = 1 / FIXED_SCALE;
      var maxCellDiff = 0, worstCell = -1, worstField = '';
      var gpuTotalMass = 0;
      for (var k = 0; k < cells; k++) {
        var gMass = gm[k] * dec;
        var gVX   = gvx[k] * dec;
        var gVY   = gvy[k] * dec;
        var gAer  = ga[k] * dec;
        gpuTotalMass += gMass;
        var dM = Math.abs(gMass - refMass[k]);
        var dX = Math.abs(gVX - refVX[k]);
        var dY = Math.abs(gVY - refVY[k]);
        var dA = Math.abs(gAer - refAer[k]);
        var dS = Math.abs(gs[k] - refSnowFx[k]) * dec;
        if (dM > maxCellDiff) { maxCellDiff = dM; worstCell = k; worstField = 'mass'; }
        if (dX > maxCellDiff) { maxCellDiff = dX; worstCell = k; worstField = 'vx'; }
        if (dY > maxCellDiff) { maxCellDiff = dY; worstCell = k; worstField = 'vy'; }
        if (dA > maxCellDiff) { maxCellDiff = dA; worstCell = k; worstField = 'aeration'; }
        if (dS > maxCellDiff) { maxCellDiff = dS; worstCell = k; worstField = 'snow mass'; }
      }
      // Mass conservation: each non-frozen particle's 9 weights sum to
      // 1 exactly, so the grid total must equal the awake count (within
      // fixed-point quantization scaled by 9 corners x cells touched).
      var massErr = Math.abs(gpuTotalMass - awake);
      var massTol = 0.02 + awake * 1e-5;

      var fail = '';
      if (maxCellDiff >= 0.02) {
        fail = 'cell ' + worstField + ' diff ' + maxCellDiff.toFixed(5) +
          ' at cell ' + worstCell + ' (gpu vs CPU reference)';
      } else if (massErr > massTol) {
        fail = 'mass not conserved — sum(cellMass)=' + gpuTotalMass.toFixed(3) +
          ' vs awake count ' + awake + ' (err ' + massErr.toFixed(4) + ')';
      }

      if (fail) {
        try {
          console.log('LiquidWGPU Stage 3: P2G FAIL — ' + fail +
            ' (' + count + ' particles, ' + awake + ' awake, grid ' +
            g.w + 'x' + g.h + ').');
        } catch (_) {}
      } else {
        try {
          console.log('LiquidWGPU Stage 3: P2G OK — ' + count +
            ' particles, maxCellDiff=' + maxCellDiff.toFixed(6) +
            ' (' + awake + ' awake, sum(cellMass)=' + gpuTotalMass.toFixed(2) +
            ' vs ' + refTotalMass.toFixed(2) + ' ref).');
        } catch (_) {}
      }
    }).catch(function (e) {
      try { console.log('LiquidWGPU Stage 3: self-test error — ' + ((e && e.message) || e)); } catch (_) {}
    });
  }

  /* ---- Stage 4 verification — pressure + grid update -------------------
   * Upload the live particle state, run the full GPU per-frame sequence
   * (buildGrid -> P2G -> clearDV -> pressure -> gridUpdate), read back the
   * resolved per-cell velocity (cellVelX/cellVelY) plus the per-particle
   * density+aeration (aux.x/aux.y) and diff against a bit-faithful CPU
   * reference of the SAME scope.
   *
   * The reference scope deliberately MATCHES the GPU kernels — it ports
   * liquidApplyGridPressure in full plus the velocity+gravity core of
   * liquidUpdateGrid, but EXCLUDES the tile-boundary bounce/friction
   * (Stage 6) and the player/rocket/explosion wakes (Stage 8), exactly
   * as the GPU gridUpdate kernel does. A diff against the full CPU
   * liquidUpdateGrid would (correctly) fail wherever a cell sits in or
   * beside a solid tile.
   *
   * Faithfulness — same two rules as the Stage-3 reference:
   *  1. f32 arithmetic — every op wrapped in Math.fround so JS f64 cannot
   *     land a floor() on the wrong side of an integer boundary.
   *  2. fixed-point accumulation — the P2G cell fields and the pressure
   *     impulse are accumulated in Int32Array fixed-point with enc()==
   *     encodeFx; the pressure gather + grid-update read them back
   *     decoded (f32(x)/FIXED_SCALE) exactly as the WGSL atomicLoad path.
   *
   * Snapshot discipline: the CPU MPM solver mutates the arrays every
   * frame and the readback is async — the reference runs over a copy
   * frozen at upload time, never the live arrays.
   * -------------------------------------------------------------------- */
  function runStage4SelfTest(instance) {
    var L = instance.liquid;
    if (!L) {
      try { console.log('LiquidWGPU Stage 4: no liquid arrays wired — pressure/grid kernels built, self-test skipped.'); } catch (_) {}
      return;
    }
    if (!instance.grid2Ready) {
      try { console.log('LiquidWGPU Stage 4: pressure/grid pipelines unavailable — self-test skipped.'); } catch (_) {}
      return;
    }
    var count = uploadParticles(instance);
    if (count === 0) {
      try { console.log('LiquidWGPU Stage 4: 0 live particles — pressure/grid self-test deferred.'); } catch (_) {}
      return;
    }
    // Freeze every input the P2G + pressure + grid-update reads, BEFORE
    // any further CPU step can move a particle.
    var a = L.arrays;
    var snap = {
      x: a.x.slice(0, count),     y: a.y.slice(0, count),
      vx: a.vx.slice(0, count),   vy: a.vy.slice(0, count),
      g00: a.g00.slice(0, count), g01: a.g01.slice(0, count),
      g10: a.g10.slice(0, count), g11: a.g11.slice(0, count),
      aeration: a.aeration.slice(0, count),
      type: a.type.slice(0, count),
      sleeping: a.sleeping.slice(0, count),
      frozen: a.frozen.slice(0, count)
    };

    // GPU: grid bounds from the snapshot, then the full per-frame chain.
    computeGridBounds(instance, count);
    var g = instance.grid;
    buildGrid(instance);
    runP2G(instance);
    runGrid2(instance);

    // ---- CPU reference — bit-faithful P2G + pressure + grid update ----
    var fr = Math.fround;
    var FX = FIXED_SCALE;
    // == WGSL encodeFx: i32(round(v * FIXED_SCALE)).
    function enc(v) { return Math.round(fr(v * FX)) | 0; }
    var cells = g.cells;
    var inv = instance.paramsHostF[7];   // f32 invCell — same bits as GPU
    var dt  = instance.paramsHostF[6];   // f32 stepDt  — same bits as GPU
    var ox = g.originX, oy = g.originY, gw = g.w;
    var i, s, ci;

    // --- Pass 1: P2G — fixed-point cell accumulators (mirror Stage 3) ---
    var refMassFx = new Int32Array(cells);
    var refOilFx  = new Int32Array(cells);
    var refAerFx  = new Int32Array(cells);
    var refVXFx   = new Int32Array(cells);
    var refVYFx   = new Int32Array(cells);
    for (i = 0; i < count; i++) {
      if (snap.frozen[i] || snap.type[i] === 5) continue;        // P2G skips frozen only
      var lx = fr(fr(snap.x[i]) * inv);
      var ly = fr(fr(snap.y[i]) * inv);
      var pvx = fr(fr(fr(snap.vx[i]) * dt) * inv);
      var pvy = fr(fr(fr(snap.vy[i]) * dt) * inv);
      var gx = Math.floor(lx);
      var gy = Math.floor(ly);
      var dx = fr(fr(fr(gx) + 0.5) - lx);
      var dy = fr(fr(fr(gy) + 0.5) - ly);
      var wx0 = fr(fr(fr(dx + 0.5) * fr(dx + 0.5)) * 0.5);
      var wx1 = fr(0.75 - fr(dx * dx));
      var wx2 = fr(fr(fr(dx - 0.5) * fr(dx - 0.5)) * 0.5);
      var wy0 = fr(fr(fr(dy + 0.5) * fr(dy + 0.5)) * 0.5);
      var wy1 = fr(0.75 - fr(dy * dy));
      var wy2 = fr(fr(fr(dy - 0.5) * fr(dy - 0.5)) * 0.5);
      var g00 = fr(snap.g00[i]), g01 = fr(snap.g01[i]),
          g10 = fr(snap.g10[i]), g11 = fr(snap.g11[i]);
      var cvx = fr(fr(pvx + fr(g00 * dx)) + fr(g01 * dy));
      var cvy = fr(fr(pvy + fr(g10 * dx)) + fr(g11 * dy));
      var aer = fr(snap.aeration[i]);
      var oilW = snap.type[i] === 1 ? 1 : 0;
      var bx = gx - ox, by = gy - oy;
      var corner = [
        [(by - 1) * gw + bx - 1, fr(wx0 * wy0), fr(fr(cvx - g00) - g01), fr(fr(cvy - g10) - g11)],
        [(by - 1) * gw + bx,     fr(wx1 * wy0), fr(cvx - g01),           fr(cvy - g11)],
        [(by - 1) * gw + bx + 1, fr(wx2 * wy0), fr(fr(cvx + g00) - g01), fr(fr(cvy + g10) - g11)],
        [ by      * gw + bx - 1, fr(wx0 * wy1), fr(cvx - g00),           fr(cvy - g10)],
        [ by      * gw + bx,     fr(wx1 * wy1), cvx,                     cvy],
        [ by      * gw + bx + 1, fr(wx2 * wy1), fr(cvx + g00),           fr(cvy + g10)],
        [(by + 1) * gw + bx - 1, fr(wx0 * wy2), fr(fr(cvx - g00) + g01), fr(fr(cvy - g10) + g11)],
        [(by + 1) * gw + bx,     fr(wx1 * wy2), fr(cvx + g01),           fr(cvy + g11)],
        [(by + 1) * gw + bx + 1, fr(wx2 * wy2), fr(fr(cvx + g00) + g01), fr(fr(cvy + g10) + g11)]
      ];
      for (s = 0; s < 9; s++) {
        var c = corner[s][0];
        if (c < 0 || c >= cells) continue;
        var w = corner[s][1];
        refMassFx[c] += enc(w);
        refOilFx[c]  += enc(fr(oilW * w));
        refAerFx[c]  += enc(fr(w * aer));
        refVXFx[c]   += enc(fr(w * corner[s][2]));
        refVYFx[c]   += enc(fr(w * corner[s][3]));
      }
    }
    // p2gNormalize — mass-normalize aeration in place (mirror Stage 3).
    for (ci = 0; ci < cells; ci++) {
      var cm0 = fr(fr(refMassFx[ci]) / FX);
      if (cm0 > 0) {
        var ca0 = fr(fr(refAerFx[ci]) / FX);
        refAerFx[ci] = enc(fr(ca0 / cm0));
      }
    }

    // --- Pass 2: pressure — port of liquidApplyGridPressure ---
    // Per AWAKE particle (skip frozen OR sleeping): recompute the 3x3
    // stencil, gather density/aeration from the decoded cell fields,
    // store density into refDensity[i], advance refAerationOut[i], and
    // scatter the pressure impulse into the fixed-point refDVXFx/DVYFx.
    var refDVXFx = new Int32Array(cells);
    var refDVYFx = new Int32Array(cells);
    var refDensity     = new Float64Array(count);
    var refAerationOut = new Float64Array(count);
    var awake = 0;
    for (i = 0; i < count; i++) {
      if (snap.frozen[i] || snap.sleeping[i] || snap.type[i] === 5) continue;
      awake++;
      var plx = fr(fr(snap.x[i]) * inv);
      var ply = fr(fr(snap.y[i]) * inv);
      var pgx = Math.floor(plx);
      var pgy = Math.floor(ply);
      var pdx = fr(fr(fr(pgx) + 0.5) - plx);
      var pdy = fr(fr(fr(pgy) + 0.5) - ply);
      var pwx0 = fr(fr(fr(pdx + 0.5) * fr(pdx + 0.5)) * 0.5);
      var pwx1 = fr(0.75 - fr(pdx * pdx));
      var pwx2 = fr(fr(fr(pdx - 0.5) * fr(pdx - 0.5)) * 0.5);
      var pwy0 = fr(fr(fr(pdy + 0.5) * fr(pdy + 0.5)) * 0.5);
      var pwy1 = fr(0.75 - fr(pdy * pdy));
      var pwy2 = fr(fr(fr(pdy - 0.5) * fr(pdy - 0.5)) * 0.5);
      var pbx = pgx - ox, pby = pgy - oy;
      var r0 = (pby - 1) * gw + pbx;
      var r1 =  pby      * gw + pbx;
      var r2 = (pby + 1) * gw + pbx;
      var nbr = [r0 - 1, r0, r0 + 1, r1 - 1, r1, r1 + 1, r2 - 1, r2, r2 + 1];
      var wgt = [
        fr(pwx0 * pwy0), fr(pwx1 * pwy0), fr(pwx2 * pwy0),
        fr(pwx0 * pwy1), fr(pwx1 * pwy1), fr(pwx2 * pwy1),
        fr(pwx0 * pwy2), fr(pwx1 * pwy2), fr(pwx2 * pwy2)
      ];
      // Gather — density/aeration from the decoded fixed-point cells.
      var density = 0, aeration = 0;
      for (s = 0; s < 9; s++) {
        var gc = nbr[s];
        var gw_ = wgt[s];
        density  = fr(density  + fr(gw_ * fr(fr(refMassFx[gc]) / FX)));
        aeration = fr(aeration + fr(gw_ * fr(fr(refAerFx[gc]) / FX)));
      }
      var oil = snap.type[i] === 1;
      var aerDamp = oil ? LIQUID_OIL_AERATION_DAMP : LIQUID_AERATION_DAMP;
      var aerBlur = oil ? LIQUID_OIL_AERATION_BLUR : LIQUID_AERATION_BLUR;
      var drySnow = snap.type[i] === 5;
      var stiff = drySnow ? LIQUID_SNOW_STIFF : oil ? LIQUID_OIL_PRESSURE_STIFF : LIQUID_PRESSURE_STIFF;
      var oldAer = fr(snap.aeration[i]);
      var newAer = fr(fr(aerDamp) * fr(oldAer + fr(fr(aeration - oldAer) * fr(aerBlur))));
      density = Math.min(density, LIQUID_DENS_CAP);   // v24.182 — anti-runaway cap (matches the WGSL min)
      refDensity[i] = density;
      refAerationOut[i] = newAer;
      var pressure = fr(fr(fr(density / fr(drySnow ? LIQUID_SNOW_DENSITY : LIQUID_DENSITY)) - 1) * fr(stiff));
      // v26.55 knee hinge twin (see the WGSL gridPressure block): exact
      // no-op at LIQUID_KNEE_W 0, so the numbered self-tests hold.
      if (LIQUID_KNEE_W > 0 && !oil && !drySnow && pressure > 0) {
        var xgK = fr(fr(density / fr(LIQUID_DENSITY)) - 1);
        if (xgK < fr(LIQUID_KNEE_W)) {
          pressure = fr(fr(fr(fr(stiff) * xgK) * xgK) / fr(2 * fr(LIQUID_KNEE_W)));
        } else {
          pressure = fr(fr(stiff) * fr(xgK - fr(fr(LIQUID_KNEE_W) * 0.5)));
        }
      }
      // v25.41 — detachment cohesion (water only), matches the WGSL block.
      if (pressure < 0) {
        var dnR = fr(density / fr(LIQUID_DENSITY));
        var ck = fr(fr(fr(0.7) - dnR) * fr(1 / 0.3));
        if (ck < 0) ck = 0; else if (ck > 1) ck = 1;
        pressure = oil || drySnow ? 0 : fr(-fr(fr(LIQUID_COHESION) * fr(stiff)) * ck);
      }
      if (density <= 0) pressure = 0;
      var volume = density > 0 ? fr(1 / density) : 0;
      var coeff  = fr(fr(volume * 4) * fr(-pressure));
      var coeffx = fr(coeff * pdx);
      var coeffy = fr(coeff * pdy);
      if (coeff !== 0) {
        var cxm = fr(coeffx - coeff), cxp = fr(coeffx + coeff);
        var cym = fr(coeffy - coeff), cyp = fr(coeffy + coeff);
        var ix = [cxm, coeffx, cxp, cxm, coeffx, cxp, cxm, coeffx, cxp];
        var iy = [cym, cym, cym, coeffy, coeffy, coeffy, cyp, cyp, cyp];
        for (s = 0; s < 9; s++) {
          var dc = nbr[s];
          var dw = wgt[s];
          refDVXFx[dc] += enc(fr(-fr(dw * ix[s])));
          refDVYFx[dc] += enc(fr(-fr(dw * iy[s])));
        }
      }
    }

    // --- Pass 3: grid update — velocity + gravity core ---
    // Per cell with mass: resolve velocity from (momentum + impulse)/mass
    // and add the oil-lerped gravity. Boundary + wake are deferred — the
    // GPU kernel omits them too, so the reference does as well.
    var refVelX = new Float64Array(cells);
    var refVelY = new Float64Array(cells);
    for (ci = 0; ci < cells; ci++) {
      var massC = fr(fr(refMassFx[ci]) / FX);
      if (massC > 0) {
        var invm = fr(1 / massC);
        var oilMassC = fr(fr(refOilFx[ci]) / FX);
        var oilK = fr(oilMassC * invm);
        var gravPx = fr(fr(LIQUID_GRAVITY) +
          fr(fr(LIQUID_OIL_GRAVITY - LIQUID_GRAVITY) * oilK));
        var gravScale = fr(fr(fr(dt) * fr(dt)) * fr(inv));
        var grav = fr(gravPx * gravScale);
        var momX = fr(fr(refVXFx[ci]) / FX);
        var momY = fr(fr(refVYFx[ci]) / FX);
        var dvX  = fr(fr(refDVXFx[ci]) / FX);
        var dvY  = fr(fr(refDVYFx[ci]) / FX);
        // v25.41 — shock limiter (matches the kernel dvCap block).
        var dvCapR = fr(fr(fr(fr(LIQUID_PRESSURE_MAX_DV) * fr(dt)) * fr(inv)) * massC);
        if (fr(LIQUID_PRESSURE_MAX_DV) > 0) {
          var dvL2R = fr(fr(dvX * dvX) + fr(dvY * dvY));
          if (dvL2R > fr(dvCapR * dvCapR)) {
            var dvScR = fr(dvCapR / fr(Math.sqrt(dvL2R)));
            dvX = fr(dvX * dvScR);
            dvY = fr(dvY * dvScR);
          }
        }
        refVelX[ci] = fr(fr(momX + dvX) * invm);
        refVelY[ci] = fr(fr(fr(momY + dvY) * invm) + grav);
      } else {
        refVelX[ci] = 0;
        refVelY[ci] = 0;
      }
    }
    // v24.115 — grid viscosity blend (mirrors the kernel's massy-4-neighbour
    // average; fr() keeps every step f32). Raw values are snapshotted first
    // so each cell blends against neighbours' UN-blended velocity, exactly
    // like the kernel's race-free recompute-from-accumulators gather.
    if (LIQUID_GRID_VISC > 0) {
      var rawVX = Float64Array.from(refVelX);
      var rawVY = Float64Array.from(refVelY);
      var gwV = g.w | 0;
      for (ci = 0; ci < cells; ci++) {
        if (fr(fr(refMassFx[ci]) / FX) <= 0) continue;
        var colV = ci % gwV;
        var sXV = 0, sYV = 0, sNV = 0;
        if (colV > 0 && fr(fr(refMassFx[ci - 1]) / FX) > 0) {
          sXV = fr(sXV + rawVX[ci - 1]); sYV = fr(sYV + rawVY[ci - 1]); sNV++;
        }
        if (colV + 1 < gwV && fr(fr(refMassFx[ci + 1]) / FX) > 0) {
          sXV = fr(sXV + rawVX[ci + 1]); sYV = fr(sYV + rawVY[ci + 1]); sNV++;
        }
        if (ci >= gwV && fr(fr(refMassFx[ci - gwV]) / FX) > 0) {
          sXV = fr(sXV + rawVX[ci - gwV]); sYV = fr(sYV + rawVY[ci - gwV]); sNV++;
        }
        if (ci + gwV < cells && fr(fr(refMassFx[ci + gwV]) / FX) > 0) {
          sXV = fr(sXV + rawVX[ci + gwV]); sYV = fr(sYV + rawVY[ci + gwV]); sNV++;
        }
        if (sNV > 0) {
          var aXV = fr(sXV / sNV), aYV = fr(sYV / sNV);
          refVelX[ci] = fr(rawVX[ci] + fr(fr(aXV - rawVX[ci]) * LIQUID_GRID_VISC));
          refVelY[ci] = fr(rawVY[ci] + fr(fr(aYV - rawVY[ci]) * LIQUID_GRID_VISC));
        }
      }
    }
    // v26.56 eddy-exchange twin (kernel: eddyPair + the capped-sum apply
    // in gridUpdate). Exact no-op at LIQUID_TURB_VISC 0, so boot-default
    // runs are untouched; faithful at any pushed value so the relative
    // Stage tolerances hold no matter when the host's first
    // liquidStateTick lands (v26.54/55 skipped this twin and the Stage 5
    // diff sat at 90-99 percent of tolerance, then failed under the
    // v26.56 calm-ramp dynamics).
    if (LIQUID_TURB_VISC > 0) {
      var exVX = (LIQUID_GRID_VISC > 0) ? rawVX : Float64Array.from(refVelX);
      var exVY = (LIQUID_GRID_VISC > 0) ? rawVY : Float64Array.from(refVelY);
      var gwT = g.w | 0;
      var pxT = fr(1 / Math.max(fr(fr(dt) * fr(inv)), 0.000001));
      var t0T = fr(fr(LIQUID_TURB_REF) * fr(0.08));
      var t1T = fr(LIQUID_TURB_REF);
      // The kernel's stability cap compares against the UNCAPPED neighbour
      // average (rawCellVel), while the pair terms use the capped one
      // (rawCellVelM). Mirror both: an earlier twin used the capped
      // snapshot for the average too, which held on quiet ponds but
      // diverged to 0.8 velocity diff on freshly-spawned worlds where the
      // pressure cap engages widely (boot-dependent Stage 5 flake).
      var uncVX = new Float64Array(cells);
      var uncVY = new Float64Array(cells);
      for (ci = 0; ci < cells; ci++) {
        var mU = fr(fr(refMassFx[ci]) / FX);
        if (mU <= 0) continue;
        var invU = fr(1 / mU);
        var oilU = fr(fr(fr(refOilFx[ci]) / FX) * invU);
        var gravU = fr(fr(LIQUID_GRAVITY + fr(fr(LIQUID_OIL_GRAVITY - LIQUID_GRAVITY) * oilU)) *
                       fr(fr(fr(dt) * fr(dt)) * fr(inv)));
        uncVX[ci] = fr(fr(fr(fr(refVXFx[ci]) / FX) + fr(fr(refDVXFx[ci]) / FX)) * invU);
        uncVY[ci] = fr(fr(fr(fr(fr(refVYFx[ci]) / FX) + fr(fr(refDVYFx[ci]) / FX)) * invU) + gravU);
      }
      for (ci = 0; ci < cells; ci++) {
        var mT = fr(fr(refMassFx[ci]) / FX);
        if (mT <= 0) continue;
        var exSX = 0, exSY = 0, avX = 0, avY = 0, avN = 0;
        var colT = ci % gwT;
        var nbrT = [colT > 0 ? ci - 1 : -1, colT + 1 < gwT ? ci + 1 : -1,
                    ci >= gwT ? ci - gwT : -1, ci + gwT < cells ? ci + gwT : -1];
        for (var nT = 0; nT < 4; nT++) {
          var cnT = nbrT[nT];
          if (cnT < 0) continue;
          var nmT = fr(fr(refMassFx[cnT]) / FX);
          if (nmT <= 0) continue;
          avX += uncVX[cnT]; avY += uncVY[cnT]; avN++;
          var dvxT = fr(exVX[cnT] - exVX[ci]);
          var dvyT = fr(exVY[cnT] - exVY[ci]);
          var muT = fr(fr(mT * nmT) / fr(mT + nmT));
          var lenT = fr(fr(Math.sqrt(fr(fr(dvxT * dvxT) + fr(dvyT * dvyT)))) * pxT);
          var tt = (lenT - t0T) / (t1T - t0T);
          if (tt < 0) tt = 0; else if (tt > 1) tt = 1;
          tt = fr(tt);
          var gateT = fr(fr(tt * tt) * fr(3 - 2 * tt));
          exSX += dvxT * fr(muT * gateT);
          exSY += dvyT * fr(muT * gateT);
        }
        if (avN === 0) continue;
        var oilKT = fr(fr(fr(refOilFx[ci]) / FX) / mT);
        var exKT = fr(fr(fr(LIQUID_TURB_VISC) * fr(1 - oilKT)) / mT);
        var ex2T = fr(fr(fr(exSX * exSX) + fr(exSY * exSY)) * fr(exKT * exKT));
        var agXT = fr(fr(avX / avN) - exVX[ci]);
        var agYT = fr(fr(avY / avN) - exVY[ci]);
        var ag2T = fr(fr(agXT * agXT) + fr(agYT * agYT));
        if (ex2T > fr(ag2T * 0.81) && ex2T > 0) {
          exKT = fr(exKT * fr(Math.sqrt(fr(fr(ag2T * 0.81) / ex2T))));
        }
        refVelX[ci] = fr(refVelX[ci] + fr(exSX * exKT));
        refVelY[ci] = fr(refVelY[ci] + fr(exSY * exKT));
      }
    }

    Promise.all([
      readbackBuffer(instance, instance.buf.cellVelX, cells * 4),
      readbackBuffer(instance, instance.buf.cellVelY, cells * 4),
      readbackBuffer(instance, instance.buf.aux,      count * 16)
    ]).then(function (res) {
      var gVelX = new Float32Array(res[0]);
      var gVelY = new Float32Array(res[1]);
      var gAux  = new Float32Array(res[2]);

      // (a) resolved per-cell velocity must match the reference.
      var maxVelDiff = 0, worstCell = -1, worstAxis = '';
      for (var k = 0; k < cells; k++) {
        var dX = Math.abs(gVelX[k] - refVelX[k]);
        var dY = Math.abs(gVelY[k] - refVelY[k]);
        if (dX > maxVelDiff) { maxVelDiff = dX; worstCell = k; worstAxis = 'x'; }
        if (dY > maxVelDiff) { maxVelDiff = dY; worstCell = k; worstAxis = 'y'; }
      }

      // (b) per-particle density (aux.x) + advanced aeration (aux.y).
      var maxAuxDiff = 0, worstP = -1, worstField = '';
      for (var p = 0; p < count; p++) {
        if (snap.frozen[p] || snap.sleeping[p] || snap.type[p] === 5) continue;  // untouched
        var dDen = Math.abs(gAux[p * 4]     - refDensity[p]);
        var dAer = Math.abs(gAux[p * 4 + 1] - refAerationOut[p]);
        if (dDen > maxAuxDiff) { maxAuxDiff = dDen; worstP = p; worstField = 'density'; }
        if (dAer > maxAuxDiff) { maxAuxDiff = dAer; worstP = p; worstField = 'aeration'; }
      }

      // Tolerances — pure fixed-point round() tie noise, scaled a little
      // by the multi-corner gather (density sums 9 decoded cells, the
      // resolved velocity divides by a small mass).
      var velTol = 0.05;
      var auxTol = 0.02;
      var fail = '';
      if (maxVelDiff >= velTol) {
        fail = 'cellVel' + worstAxis + ' diff ' + maxVelDiff.toFixed(5) +
          ' at cell ' + worstCell + ' (gpu vs CPU reference)';
      } else if (maxAuxDiff >= auxTol) {
        fail = 'particle ' + worstField + ' diff ' + maxAuxDiff.toFixed(5) +
          ' at particle ' + worstP + ' (gpu vs CPU reference)';
      }

      if (fail) {
        try {
          console.log('LiquidWGPU Stage 4: pressure+grid FAIL — ' + fail +
            ' (' + count + ' particles, ' + awake + ' awake, grid ' +
            g.w + 'x' + g.h + ').');
        } catch (_) {}
      } else {
        try {
          console.log('LiquidWGPU Stage 4: pressure+grid OK — ' + count +
            ' particles, maxVelDiff=' + maxVelDiff.toFixed(6) +
            ' (' + awake + ' awake, maxAuxDiff=' + maxAuxDiff.toFixed(6) +
            ', grid ' + g.w + 'x' + g.h + ').');
        } catch (_) {}
      }
    }).catch(function (e) {
      try { console.log('LiquidWGPU Stage 4: self-test error — ' + ((e && e.message) || e)); } catch (_) {}
    });
  }

  /* ---- Bit-faithful CPU reference — P2G + pressure + grid + G2P --------
   * The core-MPM-step reference, shared by the Stage-5 and Stage-6 self-
   * tests. Given a frozen particle snapshot it re-runs the four passes a
   * bit-faithful CPU re-implementation of liquidP2G + liquidApplyGrid-
   * Pressure + liquidUpdateGrid (velocity+gravity core) + liquidG2P, then
   * returns the per-particle post-G2P references (position, velocity, the
   * APIC C matrix, aeration, the sleeping bit + restFrames). Scope matches
   * the GPU g2p kernel — it EXCLUDES terrain collision (that is the
   * Stage-6 collide kernel; the Stage-6 self-test ports liquidMoveParticle
   * on top of this reference's output).
   *
   * Faithfulness — the two rules used throughout the self-tests:
   *  1. f32 arithmetic — every op wrapped in Math.fround so JS f64 cannot
   *     land a floor() on the wrong side of an integer boundary.
   *  2. fixed-point accumulation — the P2G cell fields + pressure impulse
   *     go through Int32Array fixed-point with enc()==encodeFx; the
   *     gathers decode (f32(x)/FIXED_SCALE) exactly as the WGSL atomicLoad
   *     path. The resolved cell velocity is plain f32 (gridUpdate writes it
   *     non-atomically) — the G2P gather reads it raw.
   *
   * Requires computeGridBounds() to have run (instance.grid + the f32
   * stepDt/invCell uniform lanes are read here).
   * -------------------------------------------------------------------- */
  function liquidG2PReference(instance, count, snap) {
    var g = instance.grid;
    var fr = Math.fround;
    var FX = FIXED_SCALE;
    // == WGSL encodeFx: i32(round(v * FIXED_SCALE)).
    function enc(v) { return Math.round(fr(v * FX)) | 0; }
    var cells = g.cells;
    var inv = instance.paramsHostF[7];   // f32 invCell — same bits as GPU
    var dt  = instance.paramsHostF[6];   // f32 stepDt  — same bits as GPU
    var ox = g.originX, oy = g.originY, gw = g.w;
    var i, s, ci;

    // --- Pass 1: P2G — fixed-point cell accumulators (mirror Stage 3/4) ---
    var refMassFx = new Int32Array(cells);
    var refOilFx  = new Int32Array(cells);
    var refAerFx  = new Int32Array(cells);
    var refVXFx   = new Int32Array(cells);
    var refVYFx   = new Int32Array(cells);
    for (i = 0; i < count; i++) {
      if (snap.frozen[i] || snap.type[i] === 5) continue;        // P2G skips frozen only
      var lx0 = fr(fr(snap.x[i]) * inv);
      var ly0 = fr(fr(snap.y[i]) * inv);
      var pvx0 = fr(fr(fr(snap.vx[i]) * dt) * inv);
      var pvy0 = fr(fr(fr(snap.vy[i]) * dt) * inv);
      var gx0 = Math.floor(lx0);
      var gy0 = Math.floor(ly0);
      var dx0 = fr(fr(fr(gx0) + 0.5) - lx0);
      var dy0 = fr(fr(fr(gy0) + 0.5) - ly0);
      var wx0 = fr(fr(fr(dx0 + 0.5) * fr(dx0 + 0.5)) * 0.5);
      var wx1 = fr(0.75 - fr(dx0 * dx0));
      var wx2 = fr(fr(fr(dx0 - 0.5) * fr(dx0 - 0.5)) * 0.5);
      var wy0 = fr(fr(fr(dy0 + 0.5) * fr(dy0 + 0.5)) * 0.5);
      var wy1 = fr(0.75 - fr(dy0 * dy0));
      var wy2 = fr(fr(fr(dy0 - 0.5) * fr(dy0 - 0.5)) * 0.5);
      var pg00 = fr(snap.g00[i]), pg01 = fr(snap.g01[i]),
          pg10 = fr(snap.g10[i]), pg11 = fr(snap.g11[i]);
      var cvx = fr(fr(pvx0 + fr(pg00 * dx0)) + fr(pg01 * dy0));
      var cvy = fr(fr(pvy0 + fr(pg10 * dx0)) + fr(pg11 * dy0));
      var aer0 = fr(snap.aeration[i]);
      var oilW = snap.type[i] === 1 ? 1 : 0;
      var bx0 = gx0 - ox, by0 = gy0 - oy;
      var corner = [
        [(by0 - 1) * gw + bx0 - 1, fr(wx0 * wy0), fr(fr(cvx - pg00) - pg01), fr(fr(cvy - pg10) - pg11)],
        [(by0 - 1) * gw + bx0,     fr(wx1 * wy0), fr(cvx - pg01),            fr(cvy - pg11)],
        [(by0 - 1) * gw + bx0 + 1, fr(wx2 * wy0), fr(fr(cvx + pg00) - pg01), fr(fr(cvy + pg10) - pg11)],
        [ by0      * gw + bx0 - 1, fr(wx0 * wy1), fr(cvx - pg00),            fr(cvy - pg10)],
        [ by0      * gw + bx0,     fr(wx1 * wy1), cvx,                       cvy],
        [ by0      * gw + bx0 + 1, fr(wx2 * wy1), fr(cvx + pg00),            fr(cvy + pg10)],
        [(by0 + 1) * gw + bx0 - 1, fr(wx0 * wy2), fr(fr(cvx - pg00) + pg01), fr(fr(cvy - pg10) + pg11)],
        [(by0 + 1) * gw + bx0,     fr(wx1 * wy2), fr(cvx + pg01),            fr(cvy + pg11)],
        [(by0 + 1) * gw + bx0 + 1, fr(wx2 * wy2), fr(fr(cvx + pg00) + pg01), fr(fr(cvy + pg10) + pg11)]
      ];
      for (s = 0; s < 9; s++) {
        var c = corner[s][0];
        if (c < 0 || c >= cells) continue;
        var w = corner[s][1];
        refMassFx[c] += enc(w);
        refOilFx[c]  += enc(fr(oilW * w));
        refAerFx[c]  += enc(fr(w * aer0));
        refVXFx[c]   += enc(fr(w * corner[s][2]));
        refVYFx[c]   += enc(fr(w * corner[s][3]));
      }
    }
    // p2gNormalize — mass-normalize aeration in place.
    for (ci = 0; ci < cells; ci++) {
      var cm0 = fr(fr(refMassFx[ci]) / FX);
      if (cm0 > 0) {
        var ca0 = fr(fr(refAerFx[ci]) / FX);
        refAerFx[ci] = enc(fr(ca0 / cm0));
      }
    }

    // --- Pass 2: pressure — port of liquidApplyGridPressure ---
    var refDVXFx = new Int32Array(cells);
    var refDVYFx = new Int32Array(cells);
    var refDensity     = new Float64Array(count);
    var refAerationOut = new Float64Array(count);
    for (i = 0; i < count; i++) {
      if (snap.frozen[i] || snap.sleeping[i] || snap.type[i] === 5) continue;
      var plx = fr(fr(snap.x[i]) * inv);
      var ply = fr(fr(snap.y[i]) * inv);
      var pgx = Math.floor(plx);
      var pgy = Math.floor(ply);
      var pdx = fr(fr(fr(pgx) + 0.5) - plx);
      var pdy = fr(fr(fr(pgy) + 0.5) - ply);
      var pwx0 = fr(fr(fr(pdx + 0.5) * fr(pdx + 0.5)) * 0.5);
      var pwx1 = fr(0.75 - fr(pdx * pdx));
      var pwx2 = fr(fr(fr(pdx - 0.5) * fr(pdx - 0.5)) * 0.5);
      var pwy0 = fr(fr(fr(pdy + 0.5) * fr(pdy + 0.5)) * 0.5);
      var pwy1 = fr(0.75 - fr(pdy * pdy));
      var pwy2 = fr(fr(fr(pdy - 0.5) * fr(pdy - 0.5)) * 0.5);
      var pbx = pgx - ox, pby = pgy - oy;
      var r0 = (pby - 1) * gw + pbx;
      var r1 =  pby      * gw + pbx;
      var r2 = (pby + 1) * gw + pbx;
      var nbr = [r0 - 1, r0, r0 + 1, r1 - 1, r1, r1 + 1, r2 - 1, r2, r2 + 1];
      var wgt = [
        fr(pwx0 * pwy0), fr(pwx1 * pwy0), fr(pwx2 * pwy0),
        fr(pwx0 * pwy1), fr(pwx1 * pwy1), fr(pwx2 * pwy1),
        fr(pwx0 * pwy2), fr(pwx1 * pwy2), fr(pwx2 * pwy2)
      ];
      var density = 0, aeration = 0;
      for (s = 0; s < 9; s++) {
        var gc = nbr[s];
        var gwt = wgt[s];
        density  = fr(density  + fr(gwt * fr(fr(refMassFx[gc]) / FX)));
        aeration = fr(aeration + fr(gwt * fr(fr(refAerFx[gc]) / FX)));
      }
      var oilP = snap.type[i] === 1;
      var aerDamp = oilP ? LIQUID_OIL_AERATION_DAMP : LIQUID_AERATION_DAMP;
      var aerBlur = oilP ? LIQUID_OIL_AERATION_BLUR : LIQUID_AERATION_BLUR;
      var drySnow = snap.type[i] === 5;
      var stiff = drySnow ? LIQUID_SNOW_STIFF : oilP ? LIQUID_OIL_PRESSURE_STIFF : LIQUID_PRESSURE_STIFF;
      var oldAer = fr(snap.aeration[i]);
      var newAerP = fr(fr(aerDamp) * fr(oldAer + fr(fr(aeration - oldAer) * fr(aerBlur))));
      density = Math.min(density, LIQUID_DENS_CAP);   // v24.182 — anti-runaway cap (matches the WGSL min)
      refDensity[i] = density;
      refAerationOut[i] = newAerP;
      var pressure = fr(fr(fr(density / fr(drySnow ? LIQUID_SNOW_DENSITY : LIQUID_DENSITY)) - 1) * fr(stiff));
      // v26.55 knee hinge twin (see the WGSL gridPressure block): exact
      // no-op at LIQUID_KNEE_W 0, so the numbered self-tests hold.
      if (LIQUID_KNEE_W > 0 && !oilP && !drySnow && pressure > 0) {
        var xgK2 = fr(fr(density / fr(LIQUID_DENSITY)) - 1);
        if (xgK2 < fr(LIQUID_KNEE_W)) {
          pressure = fr(fr(fr(fr(stiff) * xgK2) * xgK2) / fr(2 * fr(LIQUID_KNEE_W)));
        } else {
          pressure = fr(fr(stiff) * fr(xgK2 - fr(fr(LIQUID_KNEE_W) * 0.5)));
        }
      }
      // v25.41 — detachment cohesion (water only), matches the WGSL block.
      if (pressure < 0) {
        var dnR = fr(density / fr(LIQUID_DENSITY));
        var ck = fr(fr(fr(0.7) - dnR) * fr(1 / 0.3));
        if (ck < 0) ck = 0; else if (ck > 1) ck = 1;
        pressure = oilP || drySnow ? 0 : fr(-fr(fr(LIQUID_COHESION) * fr(stiff)) * ck);
      }
      if (density <= 0) pressure = 0;
      var volume = density > 0 ? fr(1 / density) : 0;
      var coeff  = fr(fr(volume * 4) * fr(-pressure));
      var coeffx = fr(coeff * pdx);
      var coeffy = fr(coeff * pdy);
      if (coeff !== 0) {
        var cxm = fr(coeffx - coeff), cxp = fr(coeffx + coeff);
        var cym = fr(coeffy - coeff), cyp = fr(coeffy + coeff);
        var ix = [cxm, coeffx, cxp, cxm, coeffx, cxp, cxm, coeffx, cxp];
        var iy = [cym, cym, cym, coeffy, coeffy, coeffy, cyp, cyp, cyp];
        for (s = 0; s < 9; s++) {
          var dc = nbr[s];
          var dw = wgt[s];
          refDVXFx[dc] += enc(fr(-fr(dw * ix[s])));
          refDVYFx[dc] += enc(fr(-fr(dw * iy[s])));
        }
      }
    }

    // --- Pass 3: grid update — velocity + gravity core ---
    var refVelX = new Float64Array(cells);
    var refVelY = new Float64Array(cells);
    for (ci = 0; ci < cells; ci++) {
      var massC = fr(fr(refMassFx[ci]) / FX);
      if (massC > 0) {
        var invm = fr(1 / massC);
        var oilMassC = fr(fr(refOilFx[ci]) / FX);
        var oilK = fr(oilMassC * invm);
        var gravPx = fr(fr(LIQUID_GRAVITY) +
          fr(fr(LIQUID_OIL_GRAVITY - LIQUID_GRAVITY) * oilK));
        var gravScale = fr(fr(fr(dt) * fr(dt)) * fr(inv));
        var grav = fr(gravPx * gravScale);
        var momX = fr(fr(refVXFx[ci]) / FX);
        var momY = fr(fr(refVYFx[ci]) / FX);
        var dvX  = fr(fr(refDVXFx[ci]) / FX);
        var dvY  = fr(fr(refDVYFx[ci]) / FX);
        // v25.41 — shock limiter (matches the kernel dvCap block).
        var dvCapR = fr(fr(fr(fr(LIQUID_PRESSURE_MAX_DV) * fr(dt)) * fr(inv)) * massC);
        if (fr(LIQUID_PRESSURE_MAX_DV) > 0) {
          var dvL2R = fr(fr(dvX * dvX) + fr(dvY * dvY));
          if (dvL2R > fr(dvCapR * dvCapR)) {
            var dvScR = fr(dvCapR / fr(Math.sqrt(dvL2R)));
            dvX = fr(dvX * dvScR);
            dvY = fr(dvY * dvScR);
          }
        }
        refVelX[ci] = fr(fr(momX + dvX) * invm);
        refVelY[ci] = fr(fr(fr(momY + dvY) * invm) + grav);
      } else {
        refVelX[ci] = 0;
        refVelY[ci] = 0;
      }
    }
    // v24.115 — grid viscosity blend (mirrors the kernel's massy-4-neighbour
    // average; fr() keeps every step f32). Raw values are snapshotted first
    // so each cell blends against neighbours' UN-blended velocity, exactly
    // like the kernel's race-free recompute-from-accumulators gather.
    if (LIQUID_GRID_VISC > 0) {
      var rawVX = Float64Array.from(refVelX);
      var rawVY = Float64Array.from(refVelY);
      var gwV = g.w | 0;
      for (ci = 0; ci < cells; ci++) {
        if (fr(fr(refMassFx[ci]) / FX) <= 0) continue;
        var colV = ci % gwV;
        var sXV = 0, sYV = 0, sNV = 0;
        if (colV > 0 && fr(fr(refMassFx[ci - 1]) / FX) > 0) {
          sXV = fr(sXV + rawVX[ci - 1]); sYV = fr(sYV + rawVY[ci - 1]); sNV++;
        }
        if (colV + 1 < gwV && fr(fr(refMassFx[ci + 1]) / FX) > 0) {
          sXV = fr(sXV + rawVX[ci + 1]); sYV = fr(sYV + rawVY[ci + 1]); sNV++;
        }
        if (ci >= gwV && fr(fr(refMassFx[ci - gwV]) / FX) > 0) {
          sXV = fr(sXV + rawVX[ci - gwV]); sYV = fr(sYV + rawVY[ci - gwV]); sNV++;
        }
        if (ci + gwV < cells && fr(fr(refMassFx[ci + gwV]) / FX) > 0) {
          sXV = fr(sXV + rawVX[ci + gwV]); sYV = fr(sYV + rawVY[ci + gwV]); sNV++;
        }
        if (sNV > 0) {
          var aXV = fr(sXV / sNV), aYV = fr(sYV / sNV);
          refVelX[ci] = fr(rawVX[ci] + fr(fr(aXV - rawVX[ci]) * LIQUID_GRID_VISC));
          refVelY[ci] = fr(rawVY[ci] + fr(fr(aYV - rawVY[ci]) * LIQUID_GRID_VISC));
        }
      }
    }
    // v26.56 eddy-exchange twin (see the Stage-4 reference for the full
    // rationale): exact no-op at LIQUID_TURB_VISC 0, faithful at any
    // pushed value so the Stage-5 tolerance holds at any push timing.
    if (LIQUID_TURB_VISC > 0) {
      var exVX = (LIQUID_GRID_VISC > 0) ? rawVX : Float64Array.from(refVelX);
      var exVY = (LIQUID_GRID_VISC > 0) ? rawVY : Float64Array.from(refVelY);
      var gwT = g.w | 0;
      var pxT = fr(1 / Math.max(fr(fr(dt) * fr(inv)), 0.000001));
      var t0T = fr(fr(LIQUID_TURB_REF) * fr(0.08));
      var t1T = fr(LIQUID_TURB_REF);
      // The kernel's stability cap compares against the UNCAPPED neighbour
      // average (rawCellVel), while the pair terms use the capped one
      // (rawCellVelM). Mirror both: an earlier twin used the capped
      // snapshot for the average too, which held on quiet ponds but
      // diverged to 0.8 velocity diff on freshly-spawned worlds where the
      // pressure cap engages widely (boot-dependent Stage 5 flake).
      var uncVX = new Float64Array(cells);
      var uncVY = new Float64Array(cells);
      for (ci = 0; ci < cells; ci++) {
        var mU = fr(fr(refMassFx[ci]) / FX);
        if (mU <= 0) continue;
        var invU = fr(1 / mU);
        var oilU = fr(fr(fr(refOilFx[ci]) / FX) * invU);
        var gravU = fr(fr(LIQUID_GRAVITY + fr(fr(LIQUID_OIL_GRAVITY - LIQUID_GRAVITY) * oilU)) *
                       fr(fr(fr(dt) * fr(dt)) * fr(inv)));
        uncVX[ci] = fr(fr(fr(fr(refVXFx[ci]) / FX) + fr(fr(refDVXFx[ci]) / FX)) * invU);
        uncVY[ci] = fr(fr(fr(fr(fr(refVYFx[ci]) / FX) + fr(fr(refDVYFx[ci]) / FX)) * invU) + gravU);
      }
      for (ci = 0; ci < cells; ci++) {
        var mT = fr(fr(refMassFx[ci]) / FX);
        if (mT <= 0) continue;
        var exSX = 0, exSY = 0, avX = 0, avY = 0, avN = 0;
        var colT = ci % gwT;
        var nbrT = [colT > 0 ? ci - 1 : -1, colT + 1 < gwT ? ci + 1 : -1,
                    ci >= gwT ? ci - gwT : -1, ci + gwT < cells ? ci + gwT : -1];
        for (var nT = 0; nT < 4; nT++) {
          var cnT = nbrT[nT];
          if (cnT < 0) continue;
          var nmT = fr(fr(refMassFx[cnT]) / FX);
          if (nmT <= 0) continue;
          avX += uncVX[cnT]; avY += uncVY[cnT]; avN++;
          var dvxT = fr(exVX[cnT] - exVX[ci]);
          var dvyT = fr(exVY[cnT] - exVY[ci]);
          var muT = fr(fr(mT * nmT) / fr(mT + nmT));
          var lenT = fr(fr(Math.sqrt(fr(fr(dvxT * dvxT) + fr(dvyT * dvyT)))) * pxT);
          var tt = (lenT - t0T) / (t1T - t0T);
          if (tt < 0) tt = 0; else if (tt > 1) tt = 1;
          tt = fr(tt);
          var gateT = fr(fr(tt * tt) * fr(3 - 2 * tt));
          exSX += dvxT * fr(muT * gateT);
          exSY += dvyT * fr(muT * gateT);
        }
        if (avN === 0) continue;
        var oilKT = fr(fr(fr(refOilFx[ci]) / FX) / mT);
        var exKT = fr(fr(fr(LIQUID_TURB_VISC) * fr(1 - oilKT)) / mT);
        var ex2T = fr(fr(fr(exSX * exSX) + fr(exSY * exSY)) * fr(exKT * exKT));
        var agXT = fr(fr(avX / avN) - exVX[ci]);
        var agYT = fr(fr(avY / avN) - exVY[ci]);
        var ag2T = fr(fr(agXT * agXT) + fr(agYT * agYT));
        if (ex2T > fr(ag2T * 0.81) && ex2T > 0) {
          exKT = fr(exKT * fr(Math.sqrt(fr(fr(ag2T * 0.81) / ex2T))));
        }
        refVelX[ci] = fr(refVelX[ci] + fr(exSX * exKT));
        refVelY[ci] = fr(refVelY[ci] + fr(exSY * exKT));
      }
    }

    // --- Pass 4: G2P — port of liquidG2P (no terrain collision) ---
    // Per particle, gather the resolved velocity over the 3x3 stencil,
    // rebuild the APIC affine matrix, clamp the new position, advance
    // aeration, run the sleep/wake tracking.
    // World-bounds clamp — f32, exactly as the WGSL kernel computes it.
    var CELL = instance.cellSize;
    var minX = fr(1 + 1e-3);
    var maxX = fr(fr(fr(instance.worldCols * instance.worldTile) / CELL) - minX);
    var minY = fr(fr(-400 * instance.worldTile) / CELL);
    var maxY = fr(fr(fr(instance.worldTotalRows + 1) * instance.worldTile) / CELL);
    var invStep = fr(1 / dt);
    // v24.174/v26.15 LOCKSTEP: the G2P kernel reads waterMotionScale +
    // damping from SimParams (sp.g2pA.x/.y/.z), and writeSimParams fills those
    // lanes from LIQUID_MATS (water = row 0, oil = row 1), not the legacy
    // LIQUID_* scalars. The live setters now update both sources. Mirror the
    // kernel's material-row source here (fr() == the f32 uniform lane the
    // kernel sees), exactly as GRAVITY/OIL_GRAVITY already do.
    var refMotion = fr(LIQUID_MATS[0].motionScale);
    var refDampW  = fr(LIQUID_MATS[0].damping);
    var refDampO  = fr(LIQUID_MATS[1].damping);
    // Reference particle outputs, seeded from the snapshot — frozen and
    // still-asleep particles stay untouched, exactly like the kernel.
    var refPX = snap.x.slice(0),   refPY = snap.y.slice(0);
    var refVXp = snap.vx.slice(0), refVYp = snap.vy.slice(0);
    var refG00 = snap.g00.slice(0), refG01 = snap.g01.slice(0);
    var refG10 = snap.g10.slice(0), refG11 = snap.g11.slice(0);
    var refAerP = new Float64Array(count);
    var refSleep = new Uint8Array(count);
    var refRest  = new Uint16Array(count);
    var g2pAwake = 0;
    for (i = 0; i < count; i++) {
      // Seed the aeration/sleep/rest reference from the pressure-pass
      // output (the CPU pressure step wrote liquidAeration before G2P).
      refSleep[i] = snap.sleeping[i];
      refRest[i]  = snap.restFrames[i];
      refAerP[i]  = (snap.frozen[i] || snap.sleeping[i] || snap.type[i] === 5) ? snap.aeration[i] : refAerationOut[i];
      if (snap.frozen[i] || snap.type[i] === 5) continue;

      // 3x3 stencil from the pre-step position (== P2G's lx/dx).
      var glx = fr(fr(snap.x[i]) * inv);
      var gly = fr(fr(snap.y[i]) * inv);
      var ggx = Math.floor(glx);
      var ggy = Math.floor(gly);
      var ddx = fr(fr(fr(ggx) + 0.5) - glx);
      var ddy = fr(fr(fr(ggy) + 0.5) - gly);
      var gwx0 = fr(fr(fr(ddx + 0.5) * fr(ddx + 0.5)) * 0.5);
      var gwx1 = fr(0.75 - fr(ddx * ddx));
      var gwx2 = fr(fr(fr(ddx - 0.5) * fr(ddx - 0.5)) * 0.5);
      var gwy0 = fr(fr(fr(ddy + 0.5) * fr(ddy + 0.5)) * 0.5);
      var gwy1 = fr(0.75 - fr(ddy * ddy));
      var gwy2 = fr(fr(fr(ddy - 0.5) * fr(ddy - 0.5)) * 0.5);
      var gbx = ggx - ox, gby = ggy - oy;
      var gr0 = (gby - 1) * gw + gbx;
      var gr1 =  gby      * gw + gbx;
      var gr2 = (gby + 1) * gw + gbx;
      var gnbr = [gr0 - 1, gr0, gr0 + 1, gr1 - 1, gr1, gr1 + 1, gr2 - 1, gr2, gr2 + 1];
      var gwgt = [
        fr(gwx0 * gwy0), fr(gwx1 * gwy0), fr(gwx2 * gwy0),
        fr(gwx0 * gwy1), fr(gwx1 * gwy1), fr(gwx2 * gwy1),
        fr(gwx0 * gwy2), fr(gwx1 * gwy2), fr(gwx2 * gwy2)
      ];

      // Sleeping particles — scan the 9 stencil cells for a wake.
      if (snap.sleeping[i]) {
        if (LIQUID_DBG_FLAGS & 1) {
          // v24.120 debug kit — no-sleep: force-wake (matches the kernel).
          refSleep[i] = 0;
          refRest[i] = 0;
        } else {
          var wakeMax = 0;
          for (s = 0; s < 9; s++) {
            var wc = gnbr[s];
            var wvx = refVelX[wc], wvy = refVelY[wc];
            var wmag = fr(fr(wvx * wvx) + fr(wvy * wvy));
            if (wmag > wakeMax) wakeMax = wmag;
          }
          // v24.150 — lively wake bar drops ~8x (matches the kernel branch).
          var wakeBarR = LIQUID_WAKE_CELL_VSQ;
          if (LIQUID_CALM < 0.5) wakeBarR = fr(LIQUID_WAKE_CELL_VSQ * 0.12);
          if (wakeMax < wakeBarR) continue;   // stays asleep
          refSleep[i] = 0;
          refRest[i] = 0;
        }
      }
      g2pAwake++;

      // Awake 9-corner gather — unrolled, mirrors the CPU stencil folds.
      var vx = 0, vy = 0, gv00 = 0, gv01 = 0, gv10 = 0, gv11 = 0;
      var wi, vxi, vyi, wvxi, wvyi;
      // s=0  ox=-1 oy=-1
      wi = gwgt[0]; vxi = refVelX[gnbr[0]]; vyi = refVelY[gnbr[0]];
      wvxi = fr(wi * vxi); wvyi = fr(wi * vyi); vx = fr(vx + wvxi); vy = fr(vy + wvyi);
      gv00 = fr(gv00 - wvxi); gv01 = fr(gv01 - wvxi); gv10 = fr(gv10 - wvyi); gv11 = fr(gv11 - wvyi);
      // s=1  ox=0  oy=-1
      wi = gwgt[1]; vxi = refVelX[gnbr[1]]; vyi = refVelY[gnbr[1]];
      wvxi = fr(wi * vxi); wvyi = fr(wi * vyi); vx = fr(vx + wvxi); vy = fr(vy + wvyi);
      gv01 = fr(gv01 - wvxi); gv11 = fr(gv11 - wvyi);
      // s=2  ox=+1 oy=-1
      wi = gwgt[2]; vxi = refVelX[gnbr[2]]; vyi = refVelY[gnbr[2]];
      wvxi = fr(wi * vxi); wvyi = fr(wi * vyi); vx = fr(vx + wvxi); vy = fr(vy + wvyi);
      gv00 = fr(gv00 + wvxi); gv01 = fr(gv01 - wvxi); gv10 = fr(gv10 + wvyi); gv11 = fr(gv11 - wvyi);
      // s=3  ox=-1 oy=0
      wi = gwgt[3]; vxi = refVelX[gnbr[3]]; vyi = refVelY[gnbr[3]];
      wvxi = fr(wi * vxi); wvyi = fr(wi * vyi); vx = fr(vx + wvxi); vy = fr(vy + wvyi);
      gv00 = fr(gv00 - wvxi); gv10 = fr(gv10 - wvyi);
      // s=4  ox=0  oy=0  (centre)
      wi = gwgt[4]; vxi = refVelX[gnbr[4]]; vyi = refVelY[gnbr[4]];
      vx = fr(vx + fr(wi * vxi)); vy = fr(vy + fr(wi * vyi));
      // s=5  ox=+1 oy=0
      wi = gwgt[5]; vxi = refVelX[gnbr[5]]; vyi = refVelY[gnbr[5]];
      wvxi = fr(wi * vxi); wvyi = fr(wi * vyi); vx = fr(vx + wvxi); vy = fr(vy + wvyi);
      gv00 = fr(gv00 + wvxi); gv10 = fr(gv10 + wvyi);
      // s=6  ox=-1 oy=+1
      wi = gwgt[6]; vxi = refVelX[gnbr[6]]; vyi = refVelY[gnbr[6]];
      wvxi = fr(wi * vxi); wvyi = fr(wi * vyi); vx = fr(vx + wvxi); vy = fr(vy + wvyi);
      gv00 = fr(gv00 - wvxi); gv01 = fr(gv01 + wvxi); gv10 = fr(gv10 - wvyi); gv11 = fr(gv11 + wvyi);
      // s=7  ox=0  oy=+1
      wi = gwgt[7]; vxi = refVelX[gnbr[7]]; vyi = refVelY[gnbr[7]];
      wvxi = fr(wi * vxi); wvyi = fr(wi * vyi); vx = fr(vx + wvxi); vy = fr(vy + wvyi);
      gv01 = fr(gv01 + wvxi); gv11 = fr(gv11 + wvyi);
      // s=8  ox=+1 oy=+1
      wi = gwgt[8]; vxi = refVelX[gnbr[8]]; vyi = refVelY[gnbr[8]];
      wvxi = fr(wi * vxi); wvyi = fr(wi * vyi); vx = fr(vx + wvxi); vy = fr(vy + wvyi);
      gv00 = fr(gv00 + wvxi); gv01 = fr(gv01 + wvxi); gv10 = fr(gv10 + wvyi); gv11 = fr(gv11 + wvyi);

      // APIC affine reconstruct — 4*(gv + v*dd).
      gv00 = fr(4 * fr(gv00 + fr(vx * ddx)));
      gv01 = fr(4 * fr(gv01 + fr(vx * ddy)));
      gv10 = fr(4 * fr(gv10 + fr(vy * ddx)));
      gv11 = fr(4 * fr(gv11 + fr(vy * ddy)));

      var oilG = snap.type[i] === 1;
      if (!oilG) {
        // refMotion = fr(LIQUID_MATS[0].motionScale) — the kernel's sp.g2pA.x,
        // NOT the live LIQUID_WATER_MOTION_SCALE scalar (see the lockstep note).
        vx = fr(vx * refMotion);
        vy = fr(vy * refMotion);
        gv00 = fr(gv00 * refMotion);
        gv01 = fr(gv01 * refMotion);
        gv10 = fr(gv10 * refMotion);
        gv11 = fr(gv11 * refMotion);
      }

      var materialR = snap.type[i];
      if (materialR >= 2) {
        var shearRateR = materialR === 5 ? LIQUID_SNOW_SHEAR : materialR === 3 ? 16 : materialR === 4 ? 8 : 0.9;
        var lateralRateR = materialR === 5 ? LIQUID_SNOW_DRAG : materialR === 3 ? 3 : materialR === 4 ? 1.5 : 0.35;
        var shearKeepR = fr(1 / fr(1 + fr(fr(shearRateR) * dt)));
        var lateralKeepR = fr(1 / fr(1 + fr(fr(lateralRateR) * dt)));
        vx = fr(vx * lateralKeepR);
        if (materialR === 5 && vy < 0) vy = fr(vy * lateralKeepR);
        gv00 = fr(gv00 * shearKeepR); gv01 = fr(gv01 * shearKeepR);
        gv10 = fr(gv10 * shearKeepR); gv11 = fr(gv11 * shearKeepR);
      }

      if (materialR === 5) {
        var supportR = fr(Math.max(0, Math.min(1, fr(fr(refDensity[i] - fr(0.3)) / fr(0.55)))));
        var slipR = fr(fr(fr(fr(LIQUID_SNOW_FRICTION * dt) * dt) * inv) * supportR);
        vx = fr(Math.sign(vx) * Math.max(0, fr(Math.abs(vx) - slipR)));
        if (vy < 0) vy = fr(Math.min(0, fr(vy + slipR)));
      }
      // v26.13 — mirror the kernel's pre-advection CFL cap. MAX_VEL is
      // world px/s; vx/vy are cell displacement for this substep.
      if (!oilG && LIQUID_MAX_VEL > 0) {
        var maxDispR = fr(fr(fr(LIQUID_MAX_VEL) * dt) * inv);
        var move2R = fr(fr(vx * vx) + fr(vy * vy));
        if (move2R > fr(maxDispR * maxDispR)) {
          var moveScR = fr(maxDispR / fr(Math.sqrt(move2R)));
          vx = fr(vx * moveScR); vy = fr(vy * moveScR);
          gv00 = fr(gv00 * moveScR); gv01 = fr(gv01 * moveScR);
          gv10 = fr(gv10 * moveScR); gv11 = fr(gv11 * moveScR);
        }
      }

      // World-bounds clamp; re-derive vx/vy as the clamped displacement.
      var npx = fr(Math.max(minX, fr(Math.min(maxX, fr(glx + vx)))));
      var npy = fr(Math.max(minY, fr(Math.min(maxY, fr(gly + vy)))));
      vx = fr(npx - glx);
      vy = fr(npy - gly);

      // Aeration — bleed in from the per-step acceleration magnitude.
      // The density + aeration this gather reads are aux.x / aux.y. The
      // Stage-4 gridPressure kernel only writes those for particles awake
      // AT PRESSURE TIME; a particle that was sleeping then but is woken
      // here still carries its uploaded (snapshot) density / aeration —
      // mirror that, else refDensity/refAerationOut are 0 for it.
      var gpvx = fr(fr(fr(snap.vx[i]) * dt) * inv);
      var gpvy = fr(fr(fr(snap.vy[i]) * dt) * inv);
      var aX = fr(vx - gpvx);
      var aY = fr(vy - gpvy);
      var alen = fr(Math.sqrt(fr(fr(aX * aX) + fr(aY * aY))));
      var auxDensity = snap.sleeping[i] ? fr(snap.density[i]) : fr(refDensity[i]);
      var auxAer     = snap.sleeping[i] ? fr(snap.aeration[i]) : fr(refAerationOut[i]);
      var densityRatio = fr(auxDensity * LIQUID_INV_DENSITY);
      var aerThr  = oilG ? LIQUID_OIL_AERATION_THRESHOLD : LIQUID_AERATION_THRESHOLD;
      var aerCoef = oilG ? LIQUID_OIL_AERATION_COEFF : LIQUID_AERATION_COEFF;
      var aerNow = auxAer;
      if (densityRatio < aerThr) {
        aerNow = fr(Math.min(1, fr(aerNow +
          fr(fr(alen * fr(1 - fr(densityRatio / aerThr))) * aerCoef))));
      }
      refAerP[i] = aerNow;

      // Damped velocity (cell -> world px/s).
      // refDampW/O = fr(LIQUID_MATS[*].damping) — the kernel's sp.g2pA.y/.z,
      // NOT the live LIQUID_DAMPING scalar (see the lockstep note above).
      var dampG = oilG ? refDampO : refDampW;
      var newVX = fr(fr(fr(vx * CELL) * invStep) * dampG);
      var newVY = fr(fr(fr(vy * CELL) * invStep) * dampG);
      // v24.112 rest brake (matches the kernel, two stages).
      var vBrk = fr(fr(newVX * newVX) + fr(newVY * newVY));
      if (materialR !== 5 && !(LIQUID_DBG_FLAGS & 2) && vBrk < LIQUID_REST_BRAKE_VSQ) {
        var bfR = (vBrk < LIQUID_REST_BRAKE_HARD_VSQ) ? LIQUID_REST_BRAKE_HARD : LIQUID_REST_BRAKE;
        // v24.145 — calm-scaled brake (matches the kernel; LIQUID_CALM is
        // the fround-quantized mirror of the g2pB.w uniform lane).
        var bfC = fr(1 + fr(fr(bfR - 1) * LIQUID_CALM));
        newVX = fr(newVX * bfC);
        newVY = fr(newVY * bfC);
      }
      // v24.173 Old-Faithful — speed-gated burst damp + hard velocity clamp
      // (water only; bit-faithful twin of the WGSL g2p kernel). The g2pC
      // lanes are the f32-rounded module consts (writeSimParams assigns into a
      // Float32Array), so each const read is fr()-wrapped to match the uniform.
      if (!oilG) {
        var bdAmp = fr(LIQUID_BURST_DAMP);
        if (bdAmp < 1) {
          var bdGLoF = fr(LIQUID_BURST_GATE_LO);
          var bdLo = fr(bdGLoF * bdGLoF);
          if (vBrk > bdLo) {
            var bdGHiF = fr(LIQUID_BURST_GATE_HI);
            var bdHi = fr(bdGHiF * bdGHiF);
            var bdT = fr(fr(vBrk - bdLo) / fr(bdHi - bdLo));
            if (bdT > 1) bdT = 1;
            var bdF = fr(1 + fr(fr(bdAmp - 1) * bdT));
            newVX = fr(newVX * bdF);
            newVY = fr(newVY * bdF);
          }
        }
        var mvMax = fr(LIQUID_MAX_VEL);
        if (mvMax > 0) {
          var mvSp2 = fr(fr(newVX * newVX) + fr(newVY * newVY));
          var mvMx2 = fr(mvMax * mvMax);
          if (mvSp2 > mvMx2) {
            var mvSc = fr(mvMax / fr(Math.sqrt(mvSp2)));
            newVX = fr(newVX * mvSc);
            newVY = fr(newVY * mvSc);
          }
        }
        // v25.41 — air drag on separated droplets (matches the WGSL g2p).
        var adAmp = fr(LIQUID_AIR_DRAG);
        if (adAmp < 1 && densityRatio < fr(0.55)) {
          var adT = fr(fr(fr(0.55) - densityRatio) * 5);
          if (adT > 1) adT = 1;
          var adF = fr(1 + fr(fr(adAmp - 1) * adT));
          newVX = fr(newVX * adF);
          newVY = fr(newVY * adF);
        }
      }
      refPX[i] = fr(npx * CELL);
      refPY[i] = fr(npy * CELL);
      refVXp[i] = newVX;
      refVYp[i] = newVY;
      refG00[i] = gv00; refG01[i] = gv01; refG10[i] = gv10; refG11[i] = gv11;

      // Sleep tracking. (debug kit: no-sleep routes to the reset branch.)
      // v24.150 — latch only while SETTLING (matches the kernel calm gate).
      if (!(LIQUID_DBG_FLAGS & 1) && LIQUID_CALM >= 0.5 && fr(fr(newVX * newVX) + fr(newVY * newVY)) < LIQUID_SLEEP_VSQ) {
        var rf = refRest[i] + 1;
        if (rf > LIQUID_SLEEP_FRAMES) {
          refSleep[i] = 1; rf = LIQUID_SLEEP_FRAMES;
          refAerP[i] = 0;   // v24.112 — foam drops at the sleep transition (matches the kernel)
        }
        refRest[i] = rf;
      } else {
        refRest[i] = 0;
      }
    }

    return {
      cells: cells, g: g,
      refPX: refPX, refPY: refPY, refVXp: refVXp, refVYp: refVYp,
      refG00: refG00, refG01: refG01, refG10: refG10, refG11: refG11,
      refAerP: refAerP, refSleep: refSleep, refRest: refRest,
      g2pAwake: g2pAwake
    };
  }

  /* ---- Stage 5 verification — G2P --------------------------------------
   * Upload the live particle state, run the full GPU core MPM step
   * (buildGrid -> P2G -> clearDV -> pressure -> gridUpdate -> g2p), read
   * back the four particle buffers (pos / affine / aux / flag) and diff
   * each vs a bit-faithful CPU reference of the SAME scope.
   *
   * The reference re-runs the Stage-4 chain in full (P2G + pressure +
   * grid-update — they produce the resolved per-cell velocity refVelX/
   * refVelY plus the per-particle refDensity / refAerationOut the G2P
   * reads), then ports liquidG2P on top: the sleeping-particle wake scan,
   * the awake 9-corner velocity + affine gather, the APIC C rebuild, the
   * water motion scale, the world-bounds position clamp, the aeration
   * advance and the sleep/wake tracking.
   *
   * Scope deliberately MATCHES the GPU kernel — it EXCLUDES the terrain
   * collision (liquidMoveParticle), exactly as the G2P kernel does. That
   * is the next stage. // TODO Stage 6
   *
   * Faithfulness — same two rules as the Stage-3/4 references:
   *  1. f32 arithmetic — every op wrapped in Math.fround so JS f64 cannot
   *     land a floor() on the wrong side of an integer boundary.
   *  2. fixed-point accumulation — the P2G cell fields + pressure impulse
   *     go through Int32Array fixed-point with enc()==encodeFx; the
   *     gathers decode (f32(x)/FIXED_SCALE) exactly as the WGSL atomicLoad
   *     path. The resolved cell velocity refVelX/refVelY is plain f32 (the
   *     gridUpdate writes it non-atomically) — the G2P gather reads it raw.
   *
   * Snapshot discipline: the CPU MPM solver mutates the arrays every
   * frame and the readback is async — the reference runs over a copy
   * frozen at upload time, never the live arrays.
   * -------------------------------------------------------------------- */
  function runStage5SelfTest(instance) {
    var L = instance.liquid;
    if (!L) {
      try { console.log('LiquidWGPU Stage 5: no liquid arrays wired — G2P kernel built, self-test skipped.'); } catch (_) {}
      instance.stage5Done = Promise.resolve();
      return instance.stage5Done;
    }
    if (!instance.g2pReady) {
      try { console.log('LiquidWGPU Stage 5: G2P pipeline unavailable — self-test skipped.'); } catch (_) {}
      instance.stage5Done = Promise.resolve();
      return instance.stage5Done;
    }
    var count = uploadParticles(instance);
    if (count === 0) {
      try { console.log('LiquidWGPU Stage 5: 0 live particles — G2P self-test deferred.'); } catch (_) {}
      instance.stage5Done = Promise.resolve();
      return instance.stage5Done;
    }
    // Freeze every input the P2G + pressure + grid-update + G2P reads,
    // BEFORE any further CPU step can move a particle.
    var a = L.arrays;
    var snap = {
      x: a.x.slice(0, count),     y: a.y.slice(0, count),
      vx: a.vx.slice(0, count),   vy: a.vy.slice(0, count),
      g00: a.g00.slice(0, count), g01: a.g01.slice(0, count),
      g10: a.g10.slice(0, count), g11: a.g11.slice(0, count),
      density: a.density.slice(0, count),
      aeration: a.aeration.slice(0, count),
      type: a.type.slice(0, count),
      origin: a.origin.slice(0, count),
      sleeping: a.sleeping.slice(0, count),
      frozen: a.frozen.slice(0, count),
      restFrames: a.restFrames.slice(0, count)
    };

    // GPU: grid bounds from the snapshot, then the full core MPM step.
    computeGridBounds(instance, count);
    var g = instance.grid;
    buildGrid(instance);
    runP2G(instance);
    runGrid2(instance);
    runG2P(instance);

    // ---- CPU reference — the shared bit-faithful core-MPM-step reference
    // (P2G + pressure + grid + G2P). Scope matches the GPU g2p kernel.
    var R = liquidG2PReference(instance, count, snap);
    var refPX = R.refPX, refPY = R.refPY, refVXp = R.refVXp, refVYp = R.refVYp;
    var refG00 = R.refG00, refG01 = R.refG01, refG10 = R.refG10, refG11 = R.refG11;
    var refAerP = R.refAerP, refSleep = R.refSleep, refRest = R.refRest;
    var g2pAwake = R.g2pAwake;

    // v26.15: keep this continuation visible to readyPromise. Host pages
    // retune the live SimParams as soon as readyPromise resolves; previously
    // that could happen while this readback was still comparing the boot
    // uniforms, producing a one-particle sleep-threshold false FAIL.
    instance.stage5Done = Promise.all([
      readbackBuffer(instance, instance.buf.pos,    count * 16),
      readbackBuffer(instance, instance.buf.affine, count * 16),
      readbackBuffer(instance, instance.buf.aux,    count * 16),
      readbackBuffer(instance, instance.buf.flag,   count * 4)
    ]).then(function (res) {
      var gPos = new Float32Array(res[0]);
      var gAff = new Float32Array(res[1]);
      var gAux = new Float32Array(res[2]);
      var gFlag = new Uint32Array(res[3]);

      var maxPosDiff = 0, maxVelDiff = 0, maxAffineDiff = 0, maxAerDiff = 0;
      var maxRefVelMag = 0;
      var flagFails = 0, identityFlagFails = 0, sleepThresholdTies = 0;
      var worstP = -1, worstWhat = '';
      for (var p = 0; p < count; p++) {
        var q = p * 4;
        // pos.xy = new position; pos.zw = new velocity.
        var dPX = Math.abs(gPos[q]     - refPX[p]);
        var dPY = Math.abs(gPos[q + 1] - refPY[p]);
        var dVX = Math.abs(gPos[q + 2] - refVXp[p]);
        var dVY = Math.abs(gPos[q + 3] - refVYp[p]);
        if (dPX > maxPosDiff) { maxPosDiff = dPX; worstP = p; worstWhat = 'pos.x'; }
        if (dPY > maxPosDiff) { maxPosDiff = dPY; worstP = p; worstWhat = 'pos.y'; }
        if (dVX > maxVelDiff) { maxVelDiff = dVX; }
        if (dVY > maxVelDiff) { maxVelDiff = dVY; }
        var avx = Math.abs(refVXp[p]); if (avx > maxRefVelMag) maxRefVelMag = avx;
        var avy = Math.abs(refVYp[p]); if (avy > maxRefVelMag) maxRefVelMag = avy;
        var dA0 = Math.abs(gAff[q]     - refG00[p]);
        var dA1 = Math.abs(gAff[q + 1] - refG01[p]);
        var dA2 = Math.abs(gAff[q + 2] - refG10[p]);
        var dA3 = Math.abs(gAff[q + 3] - refG11[p]);
        if (dA0 > maxAffineDiff) maxAffineDiff = dA0;
        if (dA1 > maxAffineDiff) maxAffineDiff = dA1;
        if (dA2 > maxAffineDiff) maxAffineDiff = dA2;
        if (dA3 > maxAffineDiff) maxAffineDiff = dA3;
        var dAer = Math.abs(gAux[q + 1] - refAerP[p]);
        if (dAer > maxAerDiff) maxAerDiff = dAer;
        // flag: type/origin must match exactly. Sleeping/restFrames also
        // match except for a narrow f32 threshold tie: GPU and reference
        // velocities may differ within the accepted numeric tolerance but
        // land on opposite sides of the hard |v| < 3 sleep comparison.
        var f = gFlag[p];
        var identityWrong = ((f & 3) | ((f >> 4) & 4)) !== snap.type[p] ||
          ((f >> 2) & 3) !== snap.origin[p];
        var sleepWrong = ((f >> 4) & 1) !== refSleep[p] ||
          ((f >> 8) & 0xffff) !== refRest[p];
        if (identityWrong || sleepWrong) {
          flagFails++;
          if (identityWrong) {
            identityFlagFails++;
          } else {
            var gpuVSq = Math.fround(Math.fround(gPos[q + 2] * gPos[q + 2]) +
              Math.fround(gPos[q + 3] * gPos[q + 3]));
            var refVSq = Math.fround(Math.fround(refVXp[p] * refVXp[p]) +
              Math.fround(refVYp[p] * refVYp[p]));
            if ((gpuVSq < LIQUID_SLEEP_VSQ) !== (refVSq < LIQUID_SLEEP_VSQ)) {
              sleepThresholdTies++;
            }
          }
          if (worstWhat === '' || worstWhat.indexOf('flag') < 0) {
            worstP = p; worstWhat = 'flag';
          }
        }
      }

      // Tolerances — pure f32 / fixed-point round() tie noise, scaled a
      // little by the multi-corner gather + the cell->world unit changes.
      // v24.10 — the velocity tolerance is RELATIVE. f32 rounding error is
      // proportional to magnitude, and a DEEP pool that hasn't fully settled at
      // boot has fast transient particles (hundreds of px/s) whose ~0.1% f32
      // divergence dwarfs the old 0.05 absolute floor (a false FAIL even though
      // position barely moves — vel FAILs while pos/affine/aer PASS). A real
      // code drift is a large FRACTION of the velocity, so 1% of the peak speed
      // (floored at 0.05) still catches drift while passing benign magnitude
      // noise. velTol scales with maxRefVelMag, reported below for triage.
      var posTol = 0.02;
      var velTol = Math.max(0.05, maxRefVelMag * 0.01);
      var affineTol = 0.05;
      var aerTol = 0.02;
      var fail = '';
      if (maxPosDiff >= posTol) {
        fail = worstWhat + ' diff ' + maxPosDiff.toFixed(5) +
          ' at particle ' + worstP + ' (gpu vs CPU reference)';
      } else if (maxVelDiff >= velTol) {
        fail = 'velocity diff ' + maxVelDiff.toFixed(5) + ' vs tol ' +
          velTol.toFixed(5) + ' (peak|v|=' + maxRefVelMag.toFixed(1) +
          ', gpu vs CPU reference)';
      } else if (maxAffineDiff >= affineTol) {
        fail = 'affine diff ' + maxAffineDiff.toFixed(5) + ' (gpu vs CPU reference)';
      } else if (maxAerDiff >= aerTol) {
        fail = 'aeration diff ' + maxAerDiff.toFixed(5) + ' (gpu vs CPU reference)';
      } else if (identityFlagFails > 0 ||
                 flagFails > sleepThresholdTies || sleepThresholdTies > 4) {
        fail = flagFails + ' particles with wrong sleeping/restFrames flag';
      }

      if (fail) {
        try {
          console.log('LiquidWGPU Stage 5: G2P FAIL — ' + fail +
            ' (' + count + ' particles, ' + g2pAwake + ' awake, grid ' +
            g.w + 'x' + g.h + ').');
        } catch (_) {}
      } else {
        try {
          console.log('LiquidWGPU Stage 5: G2P OK — ' + count +
            ' particles, maxPosDiff=' + maxPosDiff.toFixed(6) +
            ', maxVelDiff=' + maxVelDiff.toFixed(6) + '/tol' + velTol.toFixed(4) +
            ', maxAffineDiff=' + maxAffineDiff.toFixed(6) +
            ' (' + g2pAwake + ' awake, peak|v|=' + maxRefVelMag.toFixed(1) +
            ', maxAerDiff=' + maxAerDiff.toFixed(6) +
            (sleepThresholdTies ? ', sleepTie=' + sleepThresholdTies : '') +
            ', grid ' + g.w + 'x' + g.h + ').');
        } catch (_) {}
      }
    }).catch(function (e) {
      try { console.log('LiquidWGPU Stage 5: self-test error — ' + ((e && e.message) || e)); } catch (_) {}
    });
    return instance.stage5Done;
  }

  /* ---- Stage 6 verification — terrain collision ------------------------
   * Upload the live particle state, run the full GPU per-frame chain with
   * GPU terrain collision (buildGrid -> P2G -> clearDV -> pressure ->
   * gridUpdate -> g2p -> collide), read back buf.pos and diff vs a bit-
   * faithful CPU reference of the SAME scope.
   *
   * The reference re-runs the shared core-MPM-step reference (liquidG2P-
   * Reference — P2G + pressure + grid + G2P, producing the post-G2P
   * position/velocity), then ports liquidMoveParticle on top: the 4-point
   * solidity probe, the rollback to the pre-step position, the velocity
   * reflect, the 8 nudge directions and the world-bounds clamp. It samples
   * the SAME terrain bitmask the GPU was handed (instance.staging.terrain-
   * Solid, snapshotted right after uploadTerrainMask), so the CPU and GPU
   * solidity tests agree tile-for-tile.
   *
   * Scope deliberately MATCHES the GPU collide kernel — terrain only. The
   * miner-silhouette half of the CPU liquidSolidAt is excluded (Stage 8),
   * and the CPU's remove-on-non-finite is replaced by a clamp/zero on
   * both sides (Stage 8 will port removal).
   *
   * Two assertions:
   *  - maxPosDiff: GPU buf.pos vs the CPU reference (a faithful port diff
   *    — pure f32 round() tie noise).
   *  - inSolid: for EVERY GPU output position, sample the bitmask CPU-side
   *    — no particle may end inside a solid tile. Must be exactly 0.
   *
   * Snapshot discipline: the CPU MPM solver mutates the arrays every
   * frame and the readback is async — the reference runs over a copy
   * frozen at upload time, never the live arrays.
   * -------------------------------------------------------------------- */
  function runStage6SelfTest(instance) {
    var L = instance.liquid;
    if (!L) {
      try { console.log('LiquidWGPU Stage 6: no liquid arrays wired — collide kernel built, self-test skipped.'); } catch (_) {}
      return;
    }
    if (!instance.collideReady) {
      try { console.log('LiquidWGPU Stage 6: collide pipeline unavailable — self-test skipped.'); } catch (_) {}
      return;
    }
    var count = uploadParticles(instance);
    if (count === 0) {
      try { console.log('LiquidWGPU Stage 6: 0 live particles — collide self-test deferred.'); } catch (_) {}
      return;
    }
    // Freeze every input the chain reads, BEFORE any further CPU step.
    var a = L.arrays;
    var snap = {
      x: a.x.slice(0, count),     y: a.y.slice(0, count),
      vx: a.vx.slice(0, count),   vy: a.vy.slice(0, count),
      g00: a.g00.slice(0, count), g01: a.g01.slice(0, count),
      g10: a.g10.slice(0, count), g11: a.g11.slice(0, count),
      density: a.density.slice(0, count),
      aeration: a.aeration.slice(0, count),
      type: a.type.slice(0, count),
      origin: a.origin.slice(0, count),
      sleeping: a.sleeping.slice(0, count),
      frozen: a.frozen.slice(0, count),
      restFrames: a.restFrames.slice(0, count)
    };

    // GPU: grid + terrain bounds from the snapshot, fill + upload the
    // solidity mask, then the full per-frame chain ending with collide.
    computeGridBounds(instance, count);
    var g = instance.grid;
    computeTerrainBounds(instance, count);
    var terr = instance.terrain;
    uploadTerrainMask(instance);
    // Snapshot the byte/tile solidity array the GPU was handed — the CPU
    // collide reference samples the exact same mask (the staging buffer is
    // reused, so copy the active prefix now).
    var solidSnap = instance.staging.terrainSolid.slice(0, terr.tiles);
    var boreSnap = new Map();
    if (instance.paramsHost[11]) for (var at = 0; at < terr.tiles; at++) {
      if (solidSnap[at] === 2) boreSnap.set(at, L.getTerrainBoreRows(
        terr.originRow + Math.floor(at / terr.w), terr.originCol + at % terr.w));
    }
    buildGrid(instance);
    runP2G(instance);
    runGrid2(instance);
    runG2P(instance);

    // ---- CPU reference — the shared core-MPM-step reference, then a
    // bit-faithful port of liquidMoveParticle (terrain-only) on top.
    // NOTE: the collide skip predicate is NOT R.refSleep — it is the
    // GPU's own post-G2P flag buffer, read back below. See the rationale
    // at the buf.flag readback.
    var R = liquidG2PReference(instance, count, snap);
    var fr = Math.fround;
    var TILE = instance.worldTile;
    var oc = terr.originCol, orow = terr.originRow, tw = terr.w, th = terr.h;

    // terrainSolidAt — sample the snapshotted byte/tile mask. Mirrors the
    // WGSL terrainSolidAt: tile = floor(px/TILE), local index into the
    // rect, out-of-rect reads non-solid.
    function terrainSolidAt(px, py) {
      var tc = Math.floor(fr(px / TILE)) - oc;
      var tr = Math.floor(fr(py / TILE)) - orow;
      if (tc < 0 || tr < 0 || tc >= tw || tr >= th) return false;
      var idx = tr * tw + tc, rows = boreSnap.get(idx);
      if (rows) return ((rows[Math.floor(py) & 31] >>> (Math.floor(px) & 31)) & 1) === 0;
      return solidSnap[idx] !== 0;
    }
    // solidRing — the 4-point probe (terrain-only liquidSolidAt). The
    // probe offsets are f32 adds, matching the WGSL solidRing exactly.
    function solidRing(x, y, rad) {
      if (terrainSolidAt(x, fr(y + rad))) return true;
      if (terrainSolidAt(fr(x - rad), y)) return true;
      if (terrainSolidAt(fr(x + rad), y)) return true;
      if (terrainSolidAt(x, fr(y - rad))) return true;
      return false;
    }

    // The collide kernel under test consumes the GPU's OWN post-G2P state
    // (buf.pos = post-G2P x/y/vx/vy; buf.aux.zw = the g2p-stashed pre-step
    // rollback target; buf.flag = post-G2P flag, whose sleeping[4] bit is
    // the collide skip predicate). Seeding the CPU reference from the CPU
    // G2P reference (R.refPX/... , R.refSleep) instead would feed it
    // positions / a sleep bit that differ from the GPU by up to the Stage-5
    // G2P tolerance (~0.02 px on velocity) — and:
    //  - a sub-tolerance position drift across a tile boundary flips a
    //    floor(px/TILE) solidRing probe, so one side rolls back + reflects
    //    velocity (v -> -bounce*v) and the other does not;
    //  - the G2P sleep test (newVX^2+newVY^2 < LIQUID_SLEEP_VSQ) is a HARD
    //    threshold, so a sub-tolerance velocity drift for a particle near
    //    that boundary flips the sleeping bit — collide skips sleeping
    //    particles, so one side collides (reflects velocity on a terrain
    //    hit) and the other skips entirely.
    // Either way a full v*(1+bounce) divergence. Read buf.pos + buf.aux +
    // buf.flag back AFTER runG2P and BEFORE runCollide so the reference
    // collides the exact same input — and skips the exact same set — the
    // kernel does; this isolates the test to the collide logic (Stage 5
    // already independently verifies G2P matches within tolerance).
    var rC = fr(LIQUID_COLLIDE_RADIUS);
    var maxXw = fr(fr(instance.worldCols * TILE) - rC);
    var maxYw = fr(fr(instance.worldTotalRows + 2) * TILE);
    var yReset = fr(fr(instance.worldTotalRows + 1) * TILE);
    var step = fr(rC * 0.9);

    // v24.112 — the continuation below WRITES the live particle buffers (the
    // post-G2P restore) on a later task. Stage 8 defers the GPU go-live on
    // this promise so the restore can never land on top of a resident,
    // already-live sim (it used to clobber the live flag buffer with the
    // boot CPU classifier's frozen bits a few frames after go-live, leaving
    // a permanently skipped + invisible slice of the first pond).
    instance.stage6Done = Promise.all([
      readbackBuffer(instance, instance.buf.pos, count * 16),
      readbackBuffer(instance, instance.buf.aux, count * 16),
      readbackBuffer(instance, instance.buf.flag, count * 4)
    ]).then(function (g2pRes) {
      var g2pPos = new Float32Array(g2pRes[0]);   // post-G2P x/y/vx/vy
      var g2pAux = new Float32Array(g2pRes[1]);   // post-G2P aux; .zw = rollback target
      var g2pFlag = new Uint32Array(g2pRes[2]);   // post-G2P flag; bit 4 = sleeping
      // Re-seed buf.pos/aux/flag with the captured post-G2P state before
      // runCollide. The mapAsync readbacks above resolve on a LATER task,
      // so the synchronous remainder of LiquidWGPU.create() — in
      // particular runStage7SelfTest's uploadParticles() — has already run
      // and OVERWRITTEN buf.pos/aux/flag with the raw (pre-step) CPU
      // particle state. Without this restore the collide kernel would run
      // on Stage 7's upload, not the post-G2P state the CPU reference
      // collides — a data-dependent solidRing mismatch that rolls back +
      // reflects velocity on one side only (~145 px/s vel.y divergence).
      // Writing the exact captured buffers back makes the kernel collide
      // precisely g2pPos / g2pAux / g2pFlag, immune to buffer clobbering
      // by any later stage's self-test.
      instance.queue.writeBuffer(instance.buf.pos,  0, g2pPos);
      instance.queue.writeBuffer(instance.buf.aux,  0, g2pAux);
      instance.queue.writeBuffer(instance.buf.flag, 0, g2pFlag);
      // runCollide dispatches instance.uploadedCount threads; a later
      // stage's uploadParticles may have changed it (the live CPU sim
      // adds/removes particles every frame). Restore it to this test's
      // captured count so the kernel collides exactly [0,count) — the
      // same range the CPU reference and the buffer restores above cover.
      instance.uploadedCount = count;
      // Now run the GPU collide kernel — its buf.pos input is the exact
      // g2pPos just captured, its rollback target the exact g2pAux.zw.
      runCollide(instance);

      // Reference post-collide state, seeded from the GPU post-G2P output
      // (frozen / still-asleep particles stay untouched, like the kernel).
      var refPX2 = new Float32Array(count), refPY2 = new Float32Array(count);
      var refVX2 = new Float32Array(count), refVY2 = new Float32Array(count);
      var collideCount = 0;
      for (var i = 0; i < count; i++) {
        var qi = i * 4;
        var x  = g2pPos[qi];
        var y  = g2pPos[qi + 1];
        var vx = g2pPos[qi + 2];
        var vy = g2pPos[qi + 3];
        // Seed untouched: frozen / still-asleep particles keep post-G2P.
        refPX2[i] = x; refPY2[i] = y;
        refVX2[i] = vx; refVY2[i] = vy;
        // Skip frozen OR (post-G2P) sleeping — exactly the GPU collide skip.
        // The kernel reads BOTH bits from the post-G2P flag buffer
        // (sleeping[4], frozen[5]) that g2p just rewrote; mirror that read
        // bit-for-bit. Using R.refSleep here instead would re-derive the
        // sleep bit from the CPU G2P reference's velocity, which differs
        // from the GPU's by up to the Stage-5 tolerance — and the sleep
        // test is a hard threshold, so a particle near it flips. That made
        // the reference skip a particle the kernel collides (or vice
        // versa) → a full velocity divergence on any terrain hit.
        var fl = g2pFlag[i];
        var flSleeping = (fl >>> 4) & 1;
        var flFrozen   = (fl >>> 5) & 1;
        if (flFrozen || flSleeping || snap.type[i] === 5) continue;
        collideCount++;
        // Sanitize non-finite (the GPU clamps/zeros instead of removing).
        if (!(x === x))   { x = 0; }
        if (!(y === y))   { y = 0; }
        if (!(vx === vx)) { vx = 0; }
        if (!(vy === vy)) { vy = 0; }
        // bounce as f32 — the GPU's select() picks an f32 const.
        var bounce = fr(snap.type[i] === 5 ? LIQUID_SNOW_BOUNCE : snap.type[i] === 1 ? LIQUID_BOUNCE_OIL : LIQUID_BOUNCE_WATER);
        // Rollback target — the pre-step world position the g2p kernel
        // stashed into aux.zw. The WGSL `select(x, aux.z, aux.z != 0)`
        // falls back to the current x on a 0 prev — mirror that.
        var prevX = g2pAux[qi + 2] !== 0 ? g2pAux[qi + 2] : x;
        var prevY = g2pAux[qi + 3] !== 0 ? g2pAux[qi + 3] : y;
        // v26.13 — bit-faithful reference for the kernel's swept segment
        // collision. All arithmetic that feeds a probe is rounded to f32.
        var moveDXR = fr(x - prevX);
        var moveDYR = fr(y - prevY);
        var moveDistR = fr(Math.sqrt(fr(fr(moveDXR * moveDXR) + fr(moveDYR * moveDYR))));
        var moveHitR = false;
        if (moveDistR > 0.001) {
          var moveStepR = fr(Math.max(0.75, fr(rC * 0.75)));
          var moveNR = Math.min(128, Math.max(1, Math.ceil(fr(moveDistR / moveStepR))));
          var clearXR = prevX, clearYR = prevY;
          for (var moveIR = 1; moveIR <= moveNR; moveIR++) {
            var mtR = fr(moveIR / moveNR);
            var sampleXR = fr(prevX + fr(moveDXR * mtR));
            var sampleYR = fr(prevY + fr(moveDYR * mtR));
            if (solidRing(sampleXR, sampleYR, rC)) {
              x = clearXR; y = clearYR; moveHitR = true; break;
            }
            clearXR = sampleXR; clearYR = sampleYR;
          }
        } else if (solidRing(x, y, rC)) {
          x = prevX; y = prevY; moveHitR = true;
        }
        if (moveHitR) {
          vx = fr(vx * (-bounce));
          vy = fr(vy * (-bounce));
          if (solidRing(x, y, rC)) {
            // 8 nudge directions (CPU LIQ_NUDGES order); first clear wins.
            var nx, ny;
            // (0,-1)
            nx = x; ny = fr(y - step);
            if (!solidRing(nx, ny, rC)) { x = nx; y = ny; }
            else {
              // (-1,0)
              nx = fr(x - step); ny = y;
              if (!solidRing(nx, ny, rC)) { x = nx; y = ny; }
              else {
                // (1,0)
                nx = fr(x + step); ny = y;
                if (!solidRing(nx, ny, rC)) { x = nx; y = ny; }
                else {
                  // (0,1)
                  nx = x; ny = fr(y + step);
                  if (!solidRing(nx, ny, rC)) { x = nx; y = ny; }
                  else {
                    // (-1,-1)
                    nx = fr(x - step); ny = fr(y - step);
                    if (!solidRing(nx, ny, rC)) { x = nx; y = ny; }
                    else {
                      // (1,-1)
                      nx = fr(x + step); ny = fr(y - step);
                      if (!solidRing(nx, ny, rC)) { x = nx; y = ny; }
                      else {
                        // (-1,1)
                        nx = fr(x - step); ny = fr(y + step);
                        if (!solidRing(nx, ny, rC)) { x = nx; y = ny; }
                        else {
                          // (1,1)
                          nx = fr(x + step); ny = fr(y + step);
                          if (!solidRing(nx, ny, rC)) { x = nx; y = ny; }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
        if (instance.liquid.ledgeSlide && g2pAux[qi] < fr(LIQUID_DENSITY * 0.55)) {
          x = fr(x + instance.liquid.ledgeSlide(x, y, rC, instance.stepDt, instance.liquid.ledgeInset(), terrainSolidAt));
        }
        // World-bounds clamp — x both edges, y lower edge only.
        if (x < rC) { x = rC; vx = fr(Math.abs(vx) * bounce); }
        if (x > maxXw) { x = maxXw; vx = fr(-fr(Math.abs(vx) * bounce)); }
        if (y > maxYw) { y = yReset; vy = fr(-fr(Math.abs(vy) * bounce)); }
        // Final sanitize.
        if (!(x === x))   { x = rC; }
        if (!(y === y))   { y = 0; }
        if (!(vx === vx)) { vx = 0; }
        if (!(vy === vy)) { vy = 0; }
        refPX2[i] = x; refPY2[i] = y;
        refVX2[i] = vx; refVY2[i] = vy;
      }

      return readbackBuffer(instance, instance.buf.pos, count * 16)
        .then(function (res) {
      var gPos = new Float32Array(res);
      var maxPosDiff = 0, worstP = -1, worstWhat = '';
      var inSolid = 0;
      for (var p = 0; p < count; p++) {
        var q = p * 4;
        var dPX = Math.abs(gPos[q]     - refPX2[p]);
        var dPY = Math.abs(gPos[q + 1] - refPY2[p]);
        var dVX = Math.abs(gPos[q + 2] - refVX2[p]);
        var dVY = Math.abs(gPos[q + 3] - refVY2[p]);
        if (dPX > maxPosDiff) { maxPosDiff = dPX; worstP = p; worstWhat = 'pos.x'; }
        if (dPY > maxPosDiff) { maxPosDiff = dPY; worstP = p; worstWhat = 'pos.y'; }
        if (dVX > maxPosDiff) { maxPosDiff = dVX; worstP = p; worstWhat = 'vel.x'; }
        if (dVY > maxPosDiff) { maxPosDiff = dVY; worstP = p; worstWhat = 'vel.y'; }
        // Invariant — no GPU output position's CENTRE may sit inside a
        // solid tile. The centre-tile test is the true "embedded in
        // terrain" check: the 4-point probe ring legitimately touches a
        // wall for any particle resting against one (and liquidMove-
        // Particle does not guarantee a ring-clear result — it gives up
        // after 8 nudges), so ring-touch is normal; a solid CENTRE tile
        // is the actual failure. Checked for every output position.
        if (snap.type[p] !== 5 && terrainSolidAt(gPos[q], gPos[q + 1])) inSolid++;
      }
      // Tolerance — pure f32 round() tie noise from the port diff.
      var posTol = 0.02;
      var fail = '';
      if (maxPosDiff >= posTol) {
        fail = worstWhat + ' diff ' + maxPosDiff.toFixed(5) +
          ' at particle ' + worstP + ' (gpu vs CPU reference)';
      } else if (inSolid > 0) {
        fail = inSolid + ' particle(s) ended inside a solid tile';
      }
      if (fail) {
        try {
          console.log('LiquidWGPU Stage 6: collision FAIL — ' + fail +
            ' (' + count + ' particles, ' + collideCount + ' collided, terrain ' +
            tw + 'x' + th + ').');
        } catch (_) {}
      } else {
        try {
          console.log('LiquidWGPU Stage 6: collision OK — ' + count +
            ' particles, maxPosDiff=' + maxPosDiff.toFixed(6) +
            ', inSolid=' + inSolid);
        } catch (_) {}
      }
        });   // end post-collide buf.pos readback .then
    }).catch(function (e) {
      try { console.log('LiquidWGPU Stage 6: self-test error — ' + ((e && e.message) || e)); } catch (_) {}
    });
  }

  /* ---- WGSL — spatial-grid count-sort kernels ------------------------
   * Shared header: the Params uniform + the 6 grid storage buffers.
   * gridParams.originX/Y arrive as the i32 bit pattern in a u32 lane;
   * bitcast recovers the signed value. flatCell() does the per-particle
   * cx,cy and clamps to the grid like the CPU reference.
   * -------------------------------------------------------------------- */
  var WGSL_GRID_COMMON = /* wgsl */ `
struct GridParams {
  count   : u32,   // live particle count
  gridW   : u32,   // grid width  in cells
  gridH   : u32,   // grid height in cells
  originX : u32,   // i32 bit pattern — cell-space bbox min x
  originY : u32,   // i32 bit pattern — cell-space bbox min y
  cells   : u32,   // gridW * gridH
  stepDt  : f32,   // (shared paramsBuf lane 6 — named, was _pad0)
  invCell : f32,   // v15.0 — the block-marking base MUST use the same
                   // x * invCell math the P2G/pressure/G2P kernels use
                   // (flatCell's x / CELL floor can differ by one at cell
                   // boundaries in f32, letting a splat escape the marks)
  _pad2   : u32,
  _pad3   : u32,
  _pad4   : u32,
  _pad5   : u32,
  _pad6   : u32,
  _pad7   : u32,
  _pad8   : u32,
  _pad9   : u32,
  region  : vec4<f32>,   // v14.31 active-region box world px: minX,minY,maxX,maxY
};
@group(0) @binding(0) var<uniform> gp : GridParams;
@group(0) @binding(1) var<storage, read>       pos        : array<vec4<f32>>;
@group(0) @binding(2) var<storage, read_write> cellCount  : array<atomic<u32>>;
@group(0) @binding(3) var<storage, read_write> cellStart  : array<u32>;
@group(0) @binding(4) var<storage, read_write> cellCursor : array<atomic<u32>>;
@group(0) @binding(5) var<storage, read_write> blockSums  : array<u32>;
@group(0) @binding(6) var<storage, read_write> cellOf     : array<u32>;
@group(0) @binding(7) var<storage, read_write> sortedIdx  : array<u32>;
// v15.0 sparse — declared here for the sparse kernels; the dense kernels
// never reference them (unused declarations are not validated against the
// layout, so a sparse-incapable device's 8-entry layout still builds the
// dense pipelines from this same header).
@group(0) @binding(8)  var<storage, read_write> blockBitmap : array<atomic<u32>>;
@group(0) @binding(9)  var<storage, read_write> blockList   : array<u32>;
@group(0) @binding(10) var<storage, read_write> blockMeta   : array<atomic<u32>>;

const CELL : f32 = ${LIQUID_CELL_DEFAULT};
const WG   : u32 = ${WG}u;
const BLOCK_BITMAP_WORDS : u32 = ${BLOCK_BITMAP_WORDS}u;

// v15.0 — mark a block live in the bitmap (blockId = by * (gridW/16) + bx).
// Test-before-or: thousands of particles share a handful of pond blocks, so
// a plain atomicOr serialises on the few hot words; once the bit is set
// (the overwhelmingly common case) a read suffices.
fn markBlock(b : u32) {
  let w = b >> 5u;
  let m = 1u << (b & 31u);
  if ((atomicLoad(&blockBitmap[w]) & m) == 0u) {
    atomicOr(&blockBitmap[w], m);
  }
}

// Flat cell index for a particle position, clamped into the grid the
// same way the CPU reference clamps (so out-of-bbox strays still land
// in a valid cell rather than indexing past the buffers).
fn flatCell(p : vec2<f32>) -> u32 {
  let ox = bitcast<i32>(gp.originX);
  let oy = bitcast<i32>(gp.originY);
  var cx = i32(floor(p.x / CELL)) - ox;
  var cy = i32(floor(p.y / CELL)) - oy;
  cx = clamp(cx, 0, i32(gp.gridW) - 1);
  cy = clamp(cy, 0, i32(gp.gridH) - 1);
  return u32(cy) * gp.gridW + u32(cx);
}

// v14.31 — active-region cull. A particle outside gp.region is settled
// off-screen water; the sim skips it (the smaller grid does not enclose
// its cell). Must be tested before any cell-index math.
fn outOfRegion(p : vec2<f32>) -> bool {
  return p.x < gp.region.x || p.x > gp.region.z
      || p.y < gp.region.y || p.y > gp.region.w;
}
`;

  // 1. clearCells — zero cellCount over [0, cells).
  var WGSL_CLEAR = /* wgsl */ `
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid : vec3<u32>) {
  let i = gid.x;
  if (i >= gp.cells) { return; }
  atomicStore(&cellCount[i], 0u);
}
`;

  // 2. countCells — per particle: compute + store its flat cell index,
  //    then atomicAdd a 1 into that cell's counter. v15.0 — built by a
  //    template: the sparse variant (mark=true) additionally marks every
  //    16x16 block the particle's 3x3 stencil overlaps (up to 4 blocks —
  //    the stencil spans at most 2 blocks per axis). Marking from the
  //    CLAMPED cell keeps it consistent with cellOf; every cell any grid
  //    kernel can WRITE for this particle lies inside a marked block.
  function countKernel(mark, reach) {
    reach = reach || 2;
    return '\n@compute @workgroup_size(256)\n' +
      'fn main(@builtin(global_invocation_id) gid : vec3<u32>) {\n' +
      '  let i = gid.x;\n' +
      '  if (i >= gp.count) { return; }\n' +
      '  if (outOfRegion(pos[i].xy)) { return; }   // v14.31 - skip off-region\n' +
      '  let cell = flatCell(pos[i].xy);\n' +
      '  cellOf[i] = cell;\n' +
      '  atomicAdd(&cellCount[cell], 1u);\n' +
      (mark ?
      // The mark base is the P2G/pressure/G2P stencil base — the SAME
      // x * invCell floor those kernels compute (NOT flatCell's x / CELL,
      // whose f32 floor can land one cell off at boundaries). Marks cover
      // the 3x3 stencil around it; block coords clamp at the grid edge
      // (strays skip their splats via the kernel-side stray guard).
      '  let ox  = bitcast<i32>(gp.originX);\n' +
      '  let oy  = bitcast<i32>(gp.originY);\n' +
      '  let mgx = i32(floor(pos[i].x * gp.invCell)) - ox;\n' +
      '  let mgy = i32(floor(pos[i].y * gp.invCell)) - oy;\n' +
      '  let bw  = gp.gridW >> 4u;\n' +
      // +/-2 (not the stencil's +/-1): declump runs AFTER this marking and
      // may move a particle up to one cell before P2G splats, shifting the
      // 3x3 stencil by one. +/-2 covers the worst case; a 5-cell span still
      // overlaps at most 2 blocks per axis, so the 4 atomicOrs below hold.
      // Lean steps reuse these marks, so they reach LEAN_REACH instead: a
      // 29-cell span, up to 3 blocks per axis.
      '  let bx0 = u32(clamp(mgx - ' + reach + ', 0, i32(gp.gridW) - 1)) >> 4u;\n' +
      '  let by0 = u32(clamp(mgy - ' + reach + ', 0, i32(gp.gridH) - 1)) >> 4u;\n' +
      '  let bx1 = u32(clamp(mgx + ' + reach + ', 0, i32(gp.gridW) - 1)) >> 4u;\n' +
      '  let by1 = u32(clamp(mgy + ' + reach + ', 0, i32(gp.gridH) - 1)) >> 4u;\n' +
      (reach > 8 ?
      '  for (var my = by0; my <= by1; my = my + 1u) { for (var mx = bx0; mx <= bx1; mx = mx + 1u) { markBlock(my * bw + mx); } }\n' :
      '  markBlock(by0 * bw + bx0);\n' +
      '  if (bx1 != bx0) { markBlock(by0 * bw + bx1); }\n' +
      '  if (by1 != by0) {\n' +
      '    markBlock(by1 * bw + bx0);\n' +
      '    if (bx1 != bx0) { markBlock(by1 * bw + bx1); }\n' +
      '  }\n') : '') +
      '}\n';
  }
  var WGSL_COUNT = countKernel(false);
  var WGSL_COUNT_MARK = countKernel(true);
  var LEAN_REACH = 14;

  // Snow contacts never consume ordinary liquid neighbors. Reuse the same
  // grid and scans between water steps, with identical snow membership and
  // cell bounds. A sentinel keeps the shared scatter from including water.
  function snowCountKernel(mark) {
    return '@group(0) @binding(11) var<storage, read> snowFlags : array<u32>;\n' +
      '@group(0) @binding(12) var<storage, read_write> snowDispatch : array<atomic<u32>>;\n' +
      '@compute @workgroup_size(1) fn resetDispatch() { atomicStore(&snowDispatch[0],0u); atomicStore(&snowDispatch[1],1u); atomicStore(&snowDispatch[2],1u); atomicStore(&snowDispatch[3],0u); }\n' +
      countKernel(mark).replace('  if (outOfRegion(pos[i].xy)) { return; }',
        '  if (outOfRegion(pos[i].xy)) { cellOf[i] = 0xffffffffu; return; }').replace('  let cell = flatCell(pos[i].xy);',
        '  let fl = snowFlags[i];\n' +
        '  if (((fl & 3u) | ((fl >> 4u) & 4u)) != 5u) { cellOf[i] = 0xffffffffu; return; }\n' +
        '  let pending = atomicAdd(&snowDispatch[3], 1u);\n' +
        '  atomicMax(&snowDispatch[0], pending / 256u + 1u);\n' +
        '  let cell = flatCell(pos[i].xy);');
  }

  /* ---- v15.0 — sparse block bookkeeping kernels ----------------------
   * bitmapReset : ONE workgroup — zero the 256 bitmap words and reset the
   *               blockMeta indirect args to (0, 1, 1, 0).
   * blockCompact: ONE workgroup — deterministic bitmap->list compaction.
   *               Each lane owns one bitmap word (32 blocks); a workgroup
   *               scan of the per-word popcounts assigns each word its
   *               output base, then the lane streams its set bits into
   *               blockList in blockId order. Lane 255 publishes the total
   *               into blockMeta[0] — the x lane of every subsequent
   *               dispatchWorkgroupsIndirect. No CPU involvement.
   * ------------------------------------------------------------------- */
  var WGSL_BITMAP_RESET = /* wgsl */ `
@compute @workgroup_size(256)
fn main(@builtin(local_invocation_id) lid : vec3<u32>) {
  let lx = lid.x;
  if (lx < BLOCK_BITMAP_WORDS) { atomicStore(&blockBitmap[lx], 0u); }
  if (lx == 0u) {
    atomicStore(&blockMeta[0], 0u);
    atomicStore(&blockMeta[1], 1u);
    atomicStore(&blockMeta[2], 1u);
    atomicStore(&blockMeta[3], 0u);
  }
}
`;

  // An indirect dispatch makes the browser add a checking pass of its own,
  // and phones pay for each. Small grids dispatch every block instead, and
  // the unused ones return at once.
  var DIRECT_BLOCKS = 512;
  function dispatchBlocks(instance, pass) {
    var every = instance.grid.cells >> 8;
    if (every <= DIRECT_BLOCKS && !instance.indirectBlocks) pass.dispatchWorkgroups(every);
    else pass.dispatchWorkgroupsIndirect(instance.buf.blockDispatch, 0);
  }
  var WGSL_BLOCK_COMPACT = `
const NO_BLOCK : u32 = 0xffffffffu;
const DIRECT_BLOCKS : u32 = ${DIRECT_BLOCKS}u;
` + /* wgsl */ `
var<workgroup> wsum : array<u32, 256>;

@compute @workgroup_size(256)
fn main(@builtin(local_invocation_id) lid : vec3<u32>) {
  let lx = lid.x;
  let word = atomicLoad(&blockBitmap[lx]);
  let n = countOneBits(word);
  wsum[lx] = n;
  workgroupBarrier();

  // Inclusive Hillis-Steele scan of the 256 per-word popcounts.
  var offset : u32 = 1u;
  loop {
    if (offset >= 256u) { break; }
    var add : u32 = 0u;
    if (lx >= offset) { add = wsum[lx - offset]; }
    workgroupBarrier();
    if (lx >= offset) { wsum[lx] = wsum[lx] + add; }
    workgroupBarrier();
    offset = offset * 2u;
  }

  // Stream this word's set bits to blockList at the exclusive base.
  var m : u32 = word;
  var o : u32 = wsum[lx] - n;
  loop {
    if (m == 0u) { break; }
    let b = firstTrailingBit(m);
    blockList[o] = lx * 32u + b;
    m = m & (m - 1u);
    o = o + 1u;
  }
  if (lx == 255u) { atomicStore(&blockMeta[0], wsum[lx]); }
  // A direct dispatch covers every block of a small grid. Mark the rest.
  let every = gp.cells >> 8u;
  if (every <= DIRECT_BLOCKS) {
    var k = lx;
    loop {
      if (k >= every) { break; }
      if (k >= wsum[255]) { blockList[k] = NO_BLOCK; }
      k = k + 256u;
    }
  }
}
`;

  /* ---- v15.0 — sparse count-sort scan ---------------------------------
   * Same two-level exclusive scan as the dense passes A/B/C, but over the
   * ACTIVE blocks only: pass A scans each active block's 256 cellCounts
   * (one workgroup per active block, indirect), pass B single-workgroup
   * scans the per-block totals (dynamic count from blockMeta), pass C adds
   * the block bases back AND seeds cellCursor — which retires the dense
   * cellStart->cellCursor buffer copy. cellStart values land in active-
   * list compaction order rather than dense row-major order; every
   * consumer (scatter, declump's neighbour walk) only requires that the
   * per-cell segments partition [0, inRegionCount), which holds.
   * ------------------------------------------------------------------- */
  var WGSL_SCAN_LOCAL_SPARSE = /* wgsl */ `
var<workgroup> tmp : array<u32, 256>;

@compute @workgroup_size(256)
fn main(@builtin(local_invocation_id) lid : vec3<u32>,
        @builtin(workgroup_id)        wid : vec3<u32>) {
  let lx  = lid.x;
  let blk = blockList[wid.x];
  let bw  = gp.gridW >> 4u;
  let i = ((blk / bw) * 16u + (lx >> 4u)) * gp.gridW
        +  (blk % bw) * 16u + (lx & 15u);
  let v = atomicLoad(&cellCount[i]);
  tmp[lx] = v;
  workgroupBarrier();

  var offset : u32 = 1u;
  loop {
    if (offset >= WG) { break; }
    var add : u32 = 0u;
    if (lx >= offset) { add = tmp[lx - offset]; }
    workgroupBarrier();
    if (lx >= offset) { tmp[lx] = tmp[lx] + add; }
    workgroupBarrier();
    offset = offset * 2u;
  }

  cellStart[i] = tmp[lx] - v;
  if (lx == WG - 1u) {
    blockSums[wid.x] = tmp[lx];
  }
}
`;

  // B-sparse — a single workgroup exclusive-scans the ACTIVE blockSums
  // prefix (dynamic count from blockMeta[0], <= 8192; the strided
  // two-phase layout mirrors the dense WGSL_SCAN_BLOCKS).
  var WGSL_SCAN_BLOCKS_SPARSE = /* wgsl */ `
var<workgroup> chunk : array<u32, 256>;

@compute @workgroup_size(256)
fn main(@builtin(local_invocation_id) lid : vec3<u32>) {
  let lx = lid.x;
  let nblocks = atomicLoad(&blockMeta[0]);
  let per = (nblocks + WG - 1u) / WG;
  let base = lx * per;

  var s : u32 = 0u;
  var k : u32 = 0u;
  loop {
    if (k >= per) { break; }
    let idx = base + k;
    if (idx < nblocks) { s = s + blockSums[idx]; }
    k = k + 1u;
  }
  chunk[lx] = s;
  workgroupBarrier();

  var offset : u32 = 1u;
  loop {
    if (offset >= WG) { break; }
    var add : u32 = 0u;
    if (lx >= offset) { add = chunk[lx - offset]; }
    workgroupBarrier();
    if (lx >= offset) { chunk[lx] = chunk[lx] + add; }
    workgroupBarrier();
    offset = offset * 2u;
  }

  var running : u32 = 0u;
  if (lx > 0u) { running = chunk[lx - 1u]; }
  var k2 : u32 = 0u;
  loop {
    if (k2 >= per) { break; }
    let idx = base + k2;
    if (idx < nblocks) {
      let cv = blockSums[idx];
      blockSums[idx] = running;
      running = running + cv;
    }
    k2 = k2 + 1u;
  }
}
`;

  // C-sparse — add the block bases back onto each active block's 256
  // cellStarts, and seed cellCursor with the final value (replaces the
  // dense pass C + the cellStart->cellCursor copyBufferToBuffer).
  var WGSL_SCAN_ADD_SPARSE = /* wgsl */ `
@compute @workgroup_size(256)
fn main(@builtin(local_invocation_id) lid : vec3<u32>,
        @builtin(workgroup_id)        wid : vec3<u32>) {
  let lx  = lid.x;
  let blk = blockList[wid.x];
  if (blk == 0xffffffffu) { return; }
  let bw  = gp.gridW >> 4u;
  let i = ((blk / bw) * 16u + (lx >> 4u)) * gp.gridW
        +  (blk % bw) * 16u + (lx & 15u);
  let v = cellStart[i] + blockSums[wid.x];
  cellStart[i] = v;
  atomicStore(&cellCursor[i], v);
}
`;

  // v15.0 — end-of-sub-step clear, grid-layout share: re-zero the active
  // blocks' cellCounts so the global-zero invariant holds for the next
  // sub-step (the p2g / grid2 shares clear the other cell buffers).
  var WGSL_CLEAR_COUNT_SPARSE = /* wgsl */ `
@compute @workgroup_size(256)
fn main(@builtin(local_invocation_id) lid : vec3<u32>,
        @builtin(workgroup_id)        wid : vec3<u32>) {
  let blk = blockList[wid.x];
  if (blk == 0xffffffffu) { return; }
  let bw  = gp.gridW >> 4u;
  let i = ((blk / bw) * 16u + (lid.x >> 4u)) * gp.gridW
        +  (blk % bw) * 16u + (lid.x & 15u);
  atomicStore(&cellCount[i], 0u);
}
`;

  /* prefixSum — exclusive scan of cellCount -> cellStart in 3 passes:
   *   A scanLocal  : each workgroup Hillis-Steele-scans its 256-cell
   *                  block in shared memory, writes the per-cell
   *                  exclusive value to cellStart and the block total
   *                  to blockSums[workgroup].
   *   B scanBlocks : one workgroup exclusive-scans blockSums in place
   *                  (<= 4096 entries, strided to cover them all).
   *   C scanAdd    : each cell adds its block's scanned base
   *                  (blockSums[workgroup]) onto cellStart, producing
   *                  the global exclusive prefix-sum.
   * Standard two-level scan — exact, no precision loss (all u32). */
  var WGSL_SCAN_LOCAL = /* wgsl */ `
var<workgroup> tmp : array<u32, 256>;

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid : vec3<u32>,
        @builtin(local_invocation_id)  lid : vec3<u32>,
        @builtin(workgroup_id)         wid : vec3<u32>) {
  let i  = gid.x;
  let lx = lid.x;
  // Load this cell's count (0 past the active grid).
  var v : u32 = 0u;
  if (i < gp.cells) { v = atomicLoad(&cellCount[i]); }
  tmp[lx] = v;
  workgroupBarrier();

  // Inclusive Hillis-Steele scan over the 256-wide block.
  var offset : u32 = 1u;
  loop {
    if (offset >= WG) { break; }
    var add : u32 = 0u;
    if (lx >= offset) { add = tmp[lx - offset]; }
    workgroupBarrier();
    if (lx >= offset) { tmp[lx] = tmp[lx] + add; }
    workgroupBarrier();
    offset = offset * 2u;
  }

  // Inclusive -> exclusive: subtract the cell's own value.
  if (i < gp.cells) {
    cellStart[i] = tmp[lx] - v;
  }
  // Last lane publishes the block total (inclusive scan of last cell).
  if (lx == WG - 1u) {
    blockSums[wid.x] = tmp[lx];
  }
}
`;

  // B. scanBlocks — a single workgroup exclusive-scans blockSums.
  // Strided so 256 threads cover up to 256*256 = 65536 block sums
  // (we only ever have <= 4096). Two-phase: serialize per-thread
  // chunk sums through shared memory, then add the chunk base back.
  var WGSL_SCAN_BLOCKS = /* wgsl */ `
const NBLOCKS : u32 = ${SCAN_BLOCKS}u;
var<workgroup> chunk : array<u32, 256>;

@compute @workgroup_size(256)
fn main(@builtin(local_invocation_id) lid : vec3<u32>) {
  let lx = lid.x;
  // How many block-sums each thread owns (ceil division).
  let per = (NBLOCKS + WG - 1u) / WG;
  let base = lx * per;

  // Phase 1 — each thread sums its own contiguous chunk.
  var s : u32 = 0u;
  var k : u32 = 0u;
  loop {
    if (k >= per) { break; }
    let idx = base + k;
    if (idx < NBLOCKS) { s = s + blockSums[idx]; }
    k = k + 1u;
  }
  chunk[lx] = s;
  workgroupBarrier();

  // Phase 2 — inclusive Hillis-Steele scan of the per-thread chunk sums.
  var offset : u32 = 1u;
  loop {
    if (offset >= WG) { break; }
    var add : u32 = 0u;
    if (lx >= offset) { add = chunk[lx - offset]; }
    workgroupBarrier();
    if (lx >= offset) { chunk[lx] = chunk[lx] + add; }
    workgroupBarrier();
    offset = offset * 2u;
  }

  // Phase 3 — exclusive base for this thread's chunk, then a serial
  // exclusive scan inside the chunk.
  var running : u32 = 0u;
  if (lx > 0u) { running = chunk[lx - 1u]; }
  var k2 : u32 = 0u;
  loop {
    if (k2 >= per) { break; }
    let idx = base + k2;
    if (idx < NBLOCKS) {
      let cv = blockSums[idx];
      blockSums[idx] = running;
      running = running + cv;
    }
    k2 = k2 + 1u;
  }
}
`;

  // C. scanAdd — add each block's scanned base onto its cellStart segment.
  var WGSL_SCAN_ADD = /* wgsl */ `
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid : vec3<u32>,
        @builtin(workgroup_id)         wid : vec3<u32>) {
  let i = gid.x;
  if (i >= gp.cells) { return; }
  cellStart[i] = cellStart[i] + blockSums[wid.x];
}
`;

  // 4. scatter — per particle: claim the next free slot in its cell
  //    (atomic bump of cellCursor, pre-seeded from cellStart) and write
  //    the particle index there. Produces sortedIdx grouped by cell.
  var WGSL_SCATTER = /* wgsl */ `
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid : vec3<u32>) {
  let i = gid.x;
  if (i >= gp.count) { return; }
  if (outOfRegion(pos[i].xy)) { return; }   // v14.31 - skip off-region
  let cell = cellOf[i];
  let slot = atomicAdd(&cellCursor[cell], 1u);
  sortedIdx[slot] = i;
}
`;

  var WGSL_SNOW_SCATTER = WGSL_SCATTER.replace('  let cell = cellOf[i];',
    '  let cell = cellOf[i];\n  if (cell == 0xffffffffu) { return; }');

  /* ---- WGSL — P2G particle->grid scatter (Stage 3) -------------------
   * Shared header for the 3 P2G kernels. The Params uniform here adds
   * the f32 stepDt / invCell lanes; the particle buffers (pos/affine/
   * aux/flag) are read-only, the 5 fixed-point cell accumulators are
   * read_write atomics.
   *
   * Fixed-point: WGSL has no atomic<f32>, so each cell accumulator is
   * atomic<i32>. encodeFx() quantizes a float to i32; the normalize /
   * readback decode with f32(x) / FIXED_SCALE.
   * -------------------------------------------------------------------- */
  var WGSL_P2G_COMMON = /* wgsl */ `
struct P2GParams {
  count   : u32,   // live particle count
  gridW   : u32,   // grid width  in cells
  gridH   : u32,   // grid height in cells
  originX : u32,   // i32 bit pattern — cell-space bbox min x
  originY : u32,   // i32 bit pattern — cell-space bbox min y
  cells   : u32,   // gridW * gridH
  stepDt  : f32,   // sim sub-step (s) — scales velocity into momentum
  invCell : f32,   // 1 / cell pitch  — world px -> cell units
  _pad0   : u32,
  _pad1   : u32,
  _pad2   : u32,
  _pad3   : u32,
  _pad4   : u32,
  _pad5   : u32,
  _pad6   : u32,
  _pad7   : u32,
  region  : vec4<f32>,   // v14.31 active-region box world px: minX,minY,maxX,maxY
};
@group(0) @binding(0) var<uniform> gp : P2GParams;
@group(0) @binding(1) var<storage, read>       pos          : array<vec4<f32>>;
@group(0) @binding(2) var<storage, read>       affine       : array<vec4<f32>>;
@group(0) @binding(3) var<storage, read>       aux          : array<vec4<f32>>;
@group(0) @binding(4) var<storage, read>       flag         : array<u32>;
@group(0) @binding(5) var<storage, read_write> cellMass     : array<atomic<i32>>;
@group(0) @binding(6) var<storage, read_write> cellOilMass  : array<atomic<i32>>;
@group(0) @binding(7) var<storage, read_write> cellAeration : array<atomic<i32>>;
@group(0) @binding(8) var<storage, read_write> cellVX       : array<atomic<i32>>;
@group(0) @binding(9) var<storage, read_write> cellVY       : array<atomic<i32>>;

const FIXED_SCALE : f32 = ${FIXED_SCALE};

// Float -> fixed-point i32. round() matches the CPU reference's
// nearest-integer quantization for the verification diff.
fn encodeFx(v : f32) -> i32 {
  return i32(round(v * FIXED_SCALE));
}

// v14.31 — active-region cull. A particle outside gp.region is settled
// off-screen water; the sim skips it (the smaller grid does not enclose
// its cell). Must be tested before any cell-index math.
fn outOfRegion(p : vec2<f32>) -> bool {
  return p.x < gp.region.x || p.x > gp.region.z
      || p.y < gp.region.y || p.y > gp.region.w;
}
`;

  // 1. clearP2GCells: zero the six fixed-point accumulator planes over the
  //    active grid. One thread per cell.
  var WGSL_P2G_CLEAR = /* wgsl */ `
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid : vec3<u32>) {
  let i = gid.x;
  if (i >= gp.cells) { return; }
  atomicStore(&cellMass[i], 0);
  atomicStore(&cellOilMass[i], 0);
  atomicStore(&cellOilMass[i + ${GRID_MAX_CELLS}u], 0);
  atomicStore(&cellAeration[i], 0);
  atomicStore(&cellVX[i], 0);
  atomicStore(&cellVY[i], 0);
}
`;

  /* 2. p2gScatter — one thread per particle. Splats mass, APIC affine-
   *    corrected momentum, oil-mass and aeration into the 3x3 quadratic
   *    B-spline stencil. A faithful kernel-for-kernel port of the CPU
   *    liquidP2G inner loop:
   *      - frozen particles are skipped (same as the CPU `continue`).
   *      - lx/ly = world px * invCell; base cell gx,gy = floor(lx,ly).
   *      - dx,dy = cell-centre offset; quadratic weights
   *          w0 = (d+0.5)^2 * 0.5,  w1 = 0.75 - d*d,  w2 = (d-0.5)^2*0.5.
   *      - APIC: cvx = pvx + g00*dx + g01*dy (pvx already in cell units),
   *        and each of the 9 corners adds the affine term for its
   *        (+/-1, +/-1) offset, exactly as the CPU literals expand.
   *    Oil vs water: the CPU has split paths; on the GPU we always
   *    accumulate cellOilMass += oilWeight * w with oilWeight 1/0 — the
   *    water case contributes 0, branchless.
   *    The grid margin guarantees all 9 stencil cells are in [0,cells),
   *    so the dense index is computed directly with no clamp/hash. */
  var WGSL_P2G_SCATTER = /* wgsl */ `
// One stencil-corner contribution: mass += w, oilMass += oilWeight*w,
// snowMass += snowWeight*w, aeration += w*aer, momentum += w*cornerVel. Each term is quantized
// then atomicAdd'd into the fixed-point accumulator.
fn splat(cell : u32, w : f32, oilWeight : f32, snowWeight : f32, aer : f32, cvx : f32, cvy : f32) {
  atomicAdd(&cellMass[cell],     encodeFx(w));
  // Plain water carries no oil and, once calm, no foam. Adding their zeros
  // was two of every five atomic writes, the slowest part of this kernel.
  if (oilWeight > 0.0) { atomicAdd(&cellOilMass[cell], encodeFx(oilWeight * w)); }
  if (snowWeight > 0.0) {
    atomicAdd(&cellOilMass[cell + ${GRID_MAX_CELLS}u], encodeFx(w));
  }
  if (aer != 0.0) { atomicAdd(&cellAeration[cell], encodeFx(w * aer)); }
  atomicAdd(&cellVX[cell],       encodeFx(w * cvx));
  atomicAdd(&cellVY[cell],       encodeFx(w * cvy));
}

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid : vec3<u32>) {
  let i = gid.x;
  if (i >= gp.count) { return; }
  let fl = flag[i];
  if (((fl & 3u) | ((fl >> 4u) & 4u)) == 5u) { return; } // independent grain contacts
  // flag bitpack: type[0:1,6] origin[2:3] sleeping[4] frozen[5] rest[8:23].
  let frozen = (fl >> 5u) & 1u;
  if (frozen != 0u) { return; }
  if (outOfRegion(pos[i].xy)) { return; }   // v14.31 - skip off-region

  let ox = bitcast<i32>(gp.originX);
  let oy = bitcast<i32>(gp.originY);

  let pp = pos[i];
  let lx = pp.x * gp.invCell;
  let ly = pp.y * gp.invCell;
  // Velocity in cell units (CPU: vx * stepDt * invCell).
  let pvx = pp.z * gp.stepDt * gp.invCell;
  let pvy = pp.w * gp.stepDt * gp.invCell;

  let gx = i32(floor(lx));
  let gy = i32(floor(ly));
  let dx = f32(gx) + 0.5 - lx;
  let dy = f32(gy) + 0.5 - ly;

  let wx0 = (dx + 0.5) * (dx + 0.5) * 0.5;
  let wx1 = 0.75 - dx * dx;
  let wx2 = (dx - 0.5) * (dx - 0.5) * 0.5;
  let wy0 = (dy + 0.5) * (dy + 0.5) * 0.5;
  let wy1 = 0.75 - dy * dy;
  let wy2 = (dy - 0.5) * (dy - 0.5) * 0.5;

  let af = affine[i];
  let g00 = af.x;
  let g01 = af.y;
  let g10 = af.z;
  let g11 = af.w;
  let cvx = pvx + g00 * dx + g01 * dy;
  let cvy = pvy + g10 * dx + g11 * dy;
  let aer = aux[i].y;
  let material = (fl & 3u) | ((fl >> 4u) & 4u);
  let oilWeight = select(0.0, 1.0, material == 1u);
  let snowWeight = select(0.0, 1.0, material == 5u);

  // Base cell for the dense grid; the 1-cell margin keeps the whole
  // 3x3 in range so no clamp is needed.
  let bx = gx - ox;
  let by = gy - oy;
  // v15.0 — stray guard. A particle whose UNCLAMPED base sits outside the
  // padded grid (CPU-mirror-lag drift beyond the 16-cell GRID_MARGIN) used
  // to scatter through wrapped row indices into unrelated cells; the dense
  // chain wiped that garbage on the next sub-step's full clear, but the
  // sparse chain must never write outside its marked blocks. The stray's
  // splat was meaningless either way — skip it. countCells still bins it
  // (clamped flatCell) and G2P/collide keep advancing it back into range.
  if (bx < 1 || by < 1 || bx >= i32(gp.gridW) - 1 || by >= i32(gp.gridH) - 1) { return; }
  let row0 = u32((by - 1) * i32(gp.gridW) + bx);
  let row1 = u32( by      * i32(gp.gridW) + bx);
  let row2 = u32((by + 1) * i32(gp.gridW) + bx);

  // --- top row (gy - 1) ---
  splat(row0 - 1u, wx0 * wy0, oilWeight, snowWeight, aer, cvx - g00 - g01, cvy - g10 - g11);
  splat(row0,      wx1 * wy0, oilWeight, snowWeight, aer, cvx - g01,       cvy - g11);
  splat(row0 + 1u, wx2 * wy0, oilWeight, snowWeight, aer, cvx + g00 - g01, cvy + g10 - g11);
  // --- middle row (gy) ---
  splat(row1 - 1u, wx0 * wy1, oilWeight, snowWeight, aer, cvx - g00,       cvy - g10);
  splat(row1,      wx1 * wy1, oilWeight, snowWeight, aer, cvx,             cvy);
  splat(row1 + 1u, wx2 * wy1, oilWeight, snowWeight, aer, cvx + g00,       cvy + g10);
  // --- bottom row (gy + 1) ---
  splat(row2 - 1u, wx0 * wy2, oilWeight, snowWeight, aer, cvx - g00 + g01, cvy - g10 + g11);
  splat(row2,      wx1 * wy2, oilWeight, snowWeight, aer, cvx + g01,       cvy + g11);
  splat(row2 + 1u, wx2 * wy2, oilWeight, snowWeight, aer, cvx + g00 + g01, cvy + g10 + g11);
}
`;

  /* ---- v15.0 — dense/sparse cell-kernel entry templating --------------
   * Every per-cell kernel body below is written once, starting from `c` =
   * the flat dense cell index, and assembled behind one of two entries:
   *   dense  — one thread per cell of the whole bbox grid (gid.x), the
   *            pre-v15 dispatch, kept as the A/B fallback path.
   *   sparse — one 256-lane workgroup per ACTIVE block from blockList
   *            (dispatched indirectly off blockMeta); lane i maps to cell
   *            (i%16, i/16) of the block. gridW is a multiple of 16, so
   *            bw = gridW >> 4 and every mapped c is a valid dense index.
   * The `if (c >= gp.cells) return` guard inside each body stays for both
   * (a no-op under sparse; belt and braces).
   * -------------------------------------------------------------------- */
  function cellEntryDense(body) {
    return '\n@compute @workgroup_size(256)\n' +
      'fn main(@builtin(global_invocation_id) gid : vec3<u32>) {\n' +
      '  let c = gid.x;\n' + body + '}\n';
  }
  function cellEntrySparse(body) {
    return '\n@compute @workgroup_size(256)\n' +
      'fn main(@builtin(local_invocation_id) lid : vec3<u32>,\n' +
      '        @builtin(workgroup_id)        wid : vec3<u32>) {\n' +
      '  let blk = blockList[wid.x];\n' +
      '  if (blk == 0xffffffffu) { return; }\n' +
      '  let bw  = gp.gridW >> 4u;\n' +
      '  let c = ((blk / bw) * 16u + (lid.x >> 4u)) * gp.gridW\n' +
      '        +  (blk % bw) * 16u + (lid.x & 15u);\n' + body + '}\n';
  }
  // Per-layout read-only blockList declaration for the sparse variants
  // (the grid layout declares its own read_write copy in the common
  // header; binding numbers differ per layout, same pattern as simBind).
  function sparseListBind(binding) {
    return '\n@group(0) @binding(' + binding +
      ') var<storage, read> blockList : array<u32>;\n';
  }

  /* 3. p2gNormalize — per-cell mass-normalize of aeration. Ports the
   *    CPU tail loop `if (mass > 0) cellAeration /= cellMass`. Mass and
   *    aeration are both fixed-point i32; decode both, divide in float,
   *    re-encode aeration in place. cellMass / momentum are left as-is
   *    (the downstream grid-update kernel consumes the raw fixed point). */
  var WGSL_P2G_NORMALIZE_BODY = /* wgsl */ `
  if (c >= gp.cells) { return; }
  let mass = f32(atomicLoad(&cellMass[c])) / FIXED_SCALE;
  if (mass > 0.0) {
    let aer = f32(atomicLoad(&cellAeration[c])) / FIXED_SCALE;
    atomicStore(&cellAeration[c], encodeFx(aer / mass));
  }
`;
  var WGSL_P2G_NORMALIZE = cellEntryDense(WGSL_P2G_NORMALIZE_BODY);

  // v15.0 — end-of-sub-step clear, p2g-layout share: re-zero the active
  // blocks' six fixed-point accumulator planes (the grid share clears
  // cellCount, the grid2 share clears the DV impulses + resolved
  // velocity). Together they restore the global-zero invariant, which is
  // what lets the sparse chain skip the per-sub-step full-grid clears
  // (WGSL_P2G_CLEAR / clearDV / clearCells) entirely.
  var WGSL_CLEAR_P2G_SPARSE_BODY = /* wgsl */ `
  if (c >= gp.cells) { return; }
  atomicStore(&cellMass[c], 0);
  atomicStore(&cellOilMass[c], 0);
  atomicStore(&cellOilMass[c + ${GRID_MAX_CELLS}u], 0);
  atomicStore(&cellAeration[c], 0);
  atomicStore(&cellVX[c], 0);
  atomicStore(&cellVY[c], 0);
`;

  /* ---- WGSL — pressure + grid-update kernels (Stage 4) ---------------
   * The Stage-4 kernels need more cell buffers than a single bind group
   * can comfortably hold (the WebGPU minimum is 8 storage buffers per
   * stage), so they split across TWO bind-group layouts — pressure and
   * grid-update — each within the 8-buffer floor.
   *
   * Shared preamble (WGSL_GRID2_PRELUDE): the P2GParams uniform struct,
   * the FIXED_SCALE / fluid-feel constants, and encodeFx. Each layout's
   * header then declares only the buffers that layout binds.
   *
   * PRESSURE layout (clearDV + gridPressure) — 6 storage buffers:
   *   0  uniform  P2GParams
   *   1  pos          read  — particle x,y,vx,vy
   *   2  aux          rw    — density (.x) + aeration (.y) per particle
   *   3  flag         read  — type/origin/sleeping/frozen bitpack
   *   4  cellMass     rw    — fixed-point mass (read; atomic for layout)
   *   5  cellAeration rw    — fixed-point mass-normalized aeration (read)
   *   6  cellDVX      rw    — fixed-point pressure impulse, x
   *   7  cellDVY      rw    — fixed-point pressure impulse, y
   *
   * GRID-UPDATE layout (gridUpdate) — 8 storage buffers:
   *   0  uniform  P2GParams
   *   1  cellMass     rw    — fixed-point mass (read)
   *   2  cellOilMass  rw    — fixed-point oil mass (read)
   *   3  cellVX       rw    — fixed-point Stage-3 momentum, x (read)
   *   4  cellVY       rw    — fixed-point Stage-3 momentum, y (read)
   *   5  cellDVX      rw    — fixed-point pressure impulse, x (read)
   *   6  cellDVY      rw    — fixed-point pressure impulse, y (read)
   *   7  cellVelX     rw    — plain f32 resolved velocity, x (write)
   *   8  cellVelY     rw    — plain f32 resolved velocity, y (write)
   *
   * cellMass / cellAeration / cellVX / cellVY are only ever READ by the
   * Stage-4 kernels but are declared atomic<i32> because the same
   * physical buffers are the Stage-3 atomic accumulators — WGSL requires
   * the declared type to match across pipelines sharing a buffer.
   * -------------------------------------------------------------------- */
  var WGSL_GRID2_PRELUDE = /* wgsl */ `
struct P2GParams {
  count     : u32,
  gridW     : u32,
  gridH     : u32,
  originX   : u32,   // i32 bit pattern
  originY   : u32,   // i32 bit pattern
  cells     : u32,
  stepDt    : f32,
  invCell   : f32,
  worldCols : f32,
  worldTile : f32,   // v15.1 — the wake occlusion march needs the tile
  worldRows : f32,   //         pitch + the terrain rect (lanes 12-15)
  boreWords     : u32,
  tileOrigC : u32,   // i32 bit pattern
  tileOrigR : u32,   // i32 bit pattern
  tileW     : u32,
  tileH     : u32,
};
@group(0) @binding(0) var<uniform> gp : P2GParams;

const FIXED_SCALE : f32 = ${FIXED_SCALE};

// Rest density — derived (1/PDELTA^2), structural; stays a baked const.
const LIQUID_DENSITY : f32 = ${LIQUID_DENSITY};
// v14.26 — the fluid-feel physics constants (gravity, pressure stiffness,
// aeration blur/damp) now flow live through the SimParams uniform sp
// instead of being baked here. The binding is injected per-pipeline.

fn encodeFx(v : f32) -> i32 {
  return i32(round(v * FIXED_SCALE));
}
`;

  // Pressure-layout buffer header — bindings 1..7.
  var WGSL_PRESSURE_BUFS = /* wgsl */ `
@group(0) @binding(1) var<storage, read>       pos          : array<vec4<f32>>;
@group(0) @binding(2) var<storage, read_write> aux          : array<vec4<f32>>;
@group(0) @binding(3) var<storage, read>       flag         : array<u32>;
@group(0) @binding(4) var<storage, read_write> cellMass     : array<atomic<i32>>;
@group(0) @binding(5) var<storage, read_write> cellAeration : array<atomic<i32>>;
@group(0) @binding(6) var<storage, read_write> cellDVX      : array<atomic<i32>>;
@group(0) @binding(7) var<storage, read_write> cellDVY      : array<atomic<i32>>;
@group(0) @binding(9) var<storage, read_write> cellHeat     : array<atomic<i32>>;
`;

  // Grid-update-layout buffer header — bindings 1..8.
  var WGSL_GRIDUPDATE_BUFS = /* wgsl */ `
@group(0) @binding(1) var<storage, read_write> cellMass    : array<atomic<i32>>;
@group(0) @binding(2) var<storage, read_write> cellOilMass : array<atomic<i32>>;
@group(0) @binding(3) var<storage, read_write> cellVX      : array<atomic<i32>>;
@group(0) @binding(4) var<storage, read_write> cellVY      : array<atomic<i32>>;
@group(0) @binding(5) var<storage, read_write> cellDVX     : array<atomic<i32>>;
@group(0) @binding(6) var<storage, read_write> cellDVY     : array<atomic<i32>>;
@group(0) @binding(7) var<storage, read_write> cellVelX    : array<f32>;
@group(0) @binding(8) var<storage, read_write> cellVelY    : array<f32>;
`;

  /* ---- Stage 8 — game-coupled-force uniform --------------------------
   * GameParams carries the live game state the grid-update wake kernels +
   * the collide miner test read each frame: the player pose, the rocket-
   * plume state + nozzle positions, and the active explosion list. It is a
   * SECOND uniform (uniforms have their own, higher per-stage limit — the
   * 8-storage-buffer floor is untouched): binding 9 on the grid-update
   * layout, binding 5 on the collide layout.
   *
   * vec4-packed for std140 alignment:
   *   player  : (active, worldX, worldY, dir)        — dir is +1 / -1
   *   rocket  : (active, intensity, exhaustDirX, exhaustDirY)
   *   counts  : (nozzleCount, explosionCount, playerVx, playerVy)
   *             playerVx/Vy drive the silhouette coupling (v24.125):
   *             speed-gated plow eject + static rigid-boundary pin
   *   nozzles : 4 x (worldX, worldY, _, _)            — GS_MAX_NOZZLES
   *   explos  : 8 x (worldCx, worldCy, radius, blastScale)
   *             Ordinary wakes use their legacy radial push. For a charge,
   *             radius is the outer reach and blastScale a target speed.
   * Guest rings and the rig outline follow the legacy lanes, then optional
   * wave clocks and first-hit distances for water and both grain predictors.
   * Built by writeGameParams() each frame; the CPU
   * fill is the one place the game state crosses into the GPU sim.
   * -------------------------------------------------------------------- */
  var WGSL_GAME_PARAMS = /* wgsl */ `
struct GameParams {
  player  : vec4<f32>,
  rocket  : vec4<f32>,
  counts  : vec4<f32>,
  nozzles : array<vec4<f32>, ${GS_MAX_NOZZLES}>,
  explos  : array<vec4<f32>, ${GS_MAX_EXPLOSIONS}>,
  // v26.05 — bath-guest EXACT moving boundaries. Meta, 2 vec4 per guest:
  // (cx, cy, halfW, halfH) bbox reject + (active, ringN, _, _). Zeroed
  // outside the scene, so every guest path below no-ops in the world.
  guests   : array<vec4<f32>, ${GS_MAX_GUESTS * 2}>,
  // The deforming silhouette: up to ${GS_RING} ring vertices per guest,
  // (x, y, vx, vy) each — position AND local Verlet velocity, so the
  // fluid feels the true shape and the true motion of every face.
  guestPts : array<vec4<f32>, ${GS_MAX_GUESTS * GS_RING}>,
  rigMeta : vec4<f32>,
  rigBounds : vec4<f32>,
  rigPts : array<vec4<f32>, ${GS_RIG_POINTS}>, // world x/y and outward edge normal
  motion : vec4f, // immersed fraction, tread load, angular speed, liquid seconds conversion
  wind : vec4f, // valley air speed (px/s), travel (px), ground height, time (s)
  waves : array<vec4f, ${GS_MAX_EXPLOSIONS}>, // age, travel time, immersion, host seconds per step
  rays : array<vec4f, ${GS_MAX_EXPLOSIONS * GS_RAYS / 4}>,
};

// World px/s. The grid converts to and from displacement, grains already
// carry these units. Match liquidChargePush (070). A shorter grain step
// receives only its own share of the wave and lighter grains lift faster.
fn chargePush(e:u32, delta:vec2f, v:vec2f, dt:f32, powder:f32)->vec2f {
  let ex = gameP.explos[e];
  let wave = gameP.waves[e];
  let distance = length(delta);
  let q = distance / ex.z;
  let delay = wave.x - q * wave.y;
  if(q >= 1. || delay <= 0. || delay >= 0.16){return vec2f(0.);}
  if(distance > 0.001){
    let angle = atan2(delta.y,delta.x);
    let ray = u32(round(angle * (${GS_RAYS}.0 / 6.2831853)) + ${GS_RAYS}.0) % ${GS_RAYS}u;
    if(distance > gameP.rays[e * ${GS_RAYS / 4}u + ray / 4u][ray % 4u]){return vec2f(0.);}
  }
  let outward = delay < 0.05;
  let pulse = select(1.-abs(delay-0.105)/0.055, 1.-abs(delay-0.025)/0.025, outward);
  let column = max(0., 1.-abs(delta.x)/(0.28*ex.z));
  let normal = delta/max(1.,distance);
  let speed = ex.w*(1.-q)*(1.+q*0.6)*(1.+0.28*powder);
  let goal = speed*select(vec2f(-0.41*normal.x,-0.3-0.3*column*column),
    vec2f(normal.x,0.8*normal.y-0.5-column*column*(0.28+0.30*wave.z)),outward);
  let missing = clamp(1.-dot(v,goal)/max(1.,dot(goal,goal)),0.,1.25);
  let fraction = min(1.,pulse*select(24.,72.,outward)*dt);
  return goal*missing*fraction;
}

// v26.05 — a cell inside a guest is pinned to the LOCAL surface velocity
// of the nearest ring edge plus a depth-scaled outward decompression, so
// water cannot take residence inside the body and the meniscus hugs the
// exact silhouette (the v26.04 box eject evacuated water past the visible
// edge: black voids).
const GUEST_PUSH : f32 = 26.0;   // px/s of outward push per px of depth

const PLAYER_EJECT : f32 = ${LIQUID_PLAYER_EJECT};
const PLAYER_W : f32 = ${LIQUID_PLAYER_W};
const PLAYER_H : f32 = ${LIQUID_PLAYER_H};

// The surface has a normal speed even when just banking. Grid and
// particle projection use the same boundary motion at the point of touch.
fn minerMotion(at:vec2f) -> vec2f {
  let arm=at-gameP.player.yz-vec2f(PLAYER_W*.5,PLAYER_H*.56);
  return gameP.counts.zw+gameP.motion.z*vec2f(-arm.y,arm.x);
}
struct MinerContact { point : vec2<f32>, normal : vec2<f32>, distance : f32, };
fn minerContact(p : vec2<f32>) -> MinerContact {
  var q : MinerContact;
  var best = 1e30;
  var inside = true;
  let count = i32(gameP.rigMeta.x);
  for (var i = 0; i < count; i = i + 1) {
    let a = gameP.rigPts[i];
    let edge = gameP.rigPts[(i + 1) % count].xy - a.xy;
    let d = p - a.xy;
    if (dot(d, a.zw) > 0.0) { inside = false; }
    let t = clamp(dot(d, edge) / dot(edge, edge), 0.0, 1.0);
    let point = a.xy + edge * t;
    let d2 = dot(p - point, p - point);
    if (d2 < best) { best = d2; q.point = point; q.normal = a.zw; }
  }
  let dist = sqrt(best);
  q.distance = select(dist, -dist, inside);
  if (!inside && dist > 0.000001) { q.normal = (p - q.point) / dist; }
  return q;
}
fn minerContains(p : vec2<f32>, radius : f32) -> bool {
  if (gameP.player.x < 0.5 || gameP.rigMeta.x < 3.0) { return false; }
  let pad = radius + 0.15;
  if (any(p < gameP.rigBounds.xy - vec2<f32>(pad)) || any(p > gameP.rigBounds.zw + vec2<f32>(pad))) { return false; }
  return minerContact(p).distance <= pad;
}
fn pointInMiner(x : f32, y : f32) -> bool {
  if (gameP.player.x < 0.5 || gameP.rigMeta.x < 3.0) { return false; }
  let p = vec2<f32>(x, y);
  if (any(p < gameP.rigBounds.xy) || any(p > gameP.rigBounds.zw)) { return false; }
  return minerContact(p).distance <= 0.0;
}
// Cell pitch (world px / cell) — the wake needs it to place cell centres.
// WGSL_GRID2_PRELUDE does not define it (only the G2P prelude does), so
// the game-coupled block carries its own copy.
const CELL : f32 = ${LIQUID_CELL_DEFAULT};
`;

  /* Shared guest geometry for the grid wake and particle collision. The
   * previous kernels each walked guests inline and therefore let array order
   * become physics when rings touched. These helpers make containment and
   * candidate tie-breaking identical in both stages. */
  var WGSL_GUEST_GEOMETRY = /* wgsl */ `
fn guestContainsPoint(gi : i32, px : f32, py : f32) -> bool {
  let gA = gameP.guests[gi * 2];
  let gB = gameP.guests[gi * 2 + 1];
  if (gB.x < 0.5) { return false; }
  let padding = select(4.0, 0.0, gB.x > 1.5);
  if (abs(px - gA.x) > gA.z + padding || abs(py - gA.y) > gA.w + padding) {
    return false;
  }
  let gn = i32(gB.y);
  let gBase = gi * ${GS_RING};
  if (gB.x > 2.5) {
    // Convex soft skins use half planes, avoiding ray divisions and
    // returning at the first outside edge. 3/4 encode both windings.
    let winding = select(1.0, -1.0, gB.x > 3.5);
    var previous = gn - 1;
    for (var edge : i32 = 0; edge < gn; edge = edge + 1) {
      let a = gameP.guestPts[gBase + previous].xy;
      let b = gameP.guestPts[gBase + edge].xy;
      if (winding * ((b.x - a.x) * (py - a.y) - (b.y - a.y) * (px - a.x)) < 0.0) { return false; }
      previous = edge;
    }
    return true;
  }
  var inside = false;
  var gj = gn - 1;
  for (var gk : i32 = 0; gk < gn; gk = gk + 1) {
    let pa = gameP.guestPts[gBase + gk];
    let pb = gameP.guestPts[gBase + gj];
    if ((pa.y > py) != (pb.y > py)) {
      if (gB.x > 1.5) {
        let lhs = (px - pa.x) * (pb.y - pa.y);
        let rhs = (pb.x - pa.x) * (py - pa.y);
        if (select((lhs > rhs), (lhs < rhs), (pb.y > pa.y))) { inside = !inside; }
      } else if (px < (pb.x - pa.x) * (py - pa.y) / (pb.y - pa.y) + pa.x) { inside = !inside; }
    }
    gj = gk;
  }
  return inside;
}

fn guestAnyContainsPoint(px : f32, py : f32) -> bool {
  for (var gi : i32 = 0; gi < ${GS_MAX_GUESTS}; gi = gi + 1) {
    if (guestContainsPoint(gi, px, py)) { return true; }
  }
  return false;
}

// A geometry-first lexicographic tie-break makes an exact or symmetric
// overlap choose the same exterior face under every guest-slot permutation.
fn guestCandidateWins(d2 : f32, qx : f32, qy : f32,
                      fvx : f32, fvy : f32,
                      bestD2 : f32, bestQX : f32, bestQY : f32,
                      bestFVX : f32, bestFVY : f32) -> bool {
  let eps = 0.0001;
  if (d2 < bestD2 - eps) { return true; }
  if (abs(d2 - bestD2) > eps) { return false; }
  if (qx < bestQX - eps) { return true; }
  if (abs(qx - bestQX) > eps) { return false; }
  if (qy < bestQY - eps) { return true; }
  if (abs(qy - bestQY) > eps) { return false; }
  if (fvx < bestFVX - eps) { return true; }
  if (abs(fvx - bestFVX) > eps) { return false; }
  return fvy < bestFVY - eps;
}
`;

  // CPU reference for the overlap invariant. This is intentionally small and
  // independent of the live arrays: three intersecting 20-gons are projected
  // under every slot permutation. It catches a return to sequential/last-slot
  // semantics before the GPU path is allowed to call itself healthy in logs.
  function runGuestUnionOrderRegression() {
    function contains(g, x, y) {
      var inside = false;
      var j = g.length - 1;
      for (var i = 0; i < g.length; i++) {
        var a = g[i], b = g[j];
        if (((a[1] > y) !== (b[1] > y)) &&
            x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) {
          inside = !inside;
        }
        j = i;
      }
      return inside;
    }
    function anyContains(gs, x, y) {
      for (var i = 0; i < gs.length; i++) if (contains(gs[i], x, y)) return true;
      return false;
    }
    function wins(c, b) {
      if (!b) return true;
      var eps = 0.0001;
      var keys = ['d2', 'qx', 'qy', 'vx', 'vy'];
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        if (c[k] < b[k] - eps) return true;
        if (Math.abs(c[k] - b[k]) > eps) return false;
      }
      return false;
    }
    function project(gs, x, y) {
      var best = null;
      for (var gi = 0; gi < gs.length; gi++) {
        var g = gs[gi];
        if (!contains(g, x, y)) continue;
        var j = g.length - 1;
        for (var i = 0; i < g.length; i++) {
          var a = g[i], b = g[j];
          j = i;
          var ex = b[0] - a[0], ey = b[1] - a[1];
          var el2 = Math.max(ex * ex + ey * ey, 1e-6);
          var et = Math.max(0, Math.min(1,
            ((x - a[0]) * ex + (y - a[1]) * ey) / el2));
          var qx = a[0] + ex * et, qy = a[1] + ey * et;
          var dx = qx - x, dy = qy - y, d2 = dx * dx + dy * dy;
          if (d2 < 1e-6) continue;
          var dl = Math.sqrt(d2);
          var tx = qx + dx / dl * 0.5, ty = qy + dy / dl * 0.5;
          if (anyContains(gs, tx, ty)) continue;
          var c = {
            d2: d2, qx: qx, qy: qy,
            vx: a[2] + (b[2] - a[2]) * et,
            vy: a[3] + (b[3] - a[3]) * et,
            tx: tx, ty: ty
          };
          if (wins(c, best)) best = c;
        }
      }
      return best;
    }
    function ring(cx, cy, r, vx, vy) {
      var out = [];
      for (var i = 0; i < GS_RING; i++) {
        var a = Math.PI * 2 * i / GS_RING;
        out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r, vx, vy]);
      }
      return out;
    }
    var base = [ring(-10, 0, 22, -4, 1), ring(10, 0, 22, 3, -2),
                ring(0, 12, 22, 1, 2)];
    var orders = [[0, 1, 2], [0, 2, 1], [1, 0, 2],
                  [1, 2, 0], [2, 0, 1], [2, 1, 0]];
    var ref = null;
    for (var p = 0; p < orders.length; p++) {
      var gs = [base[orders[p][0]], base[orders[p][1]], base[orders[p][2]]];
      var got = project(gs, 0, 0);
      if (!got || anyContains(gs, got.tx, got.ty)) return false;
      if (!ref) ref = got;
      else if (Math.abs(got.tx - ref.tx) > 1e-6 ||
               Math.abs(got.ty - ref.ty) > 1e-6 ||
               Math.abs(got.vx - ref.vx) > 1e-6 ||
               Math.abs(got.vy - ref.vy) > 1e-6) return false;
    }
    return true;
  }

  /* ---- v14.26 — live-tunable sim physics uniform ---------------------
   * The fluid-feel physics constants used to be string-baked into the
   * compute kernels as WGSL `const`s (interpolated at module load), so a
   * physics edit needed a pipeline rebuild. v14.26 routes the 25 baked
   * physics constants through ONE shared "sim tunables" uniform buffer
   * (the same trick v14.25 used for the render colours): every compute
   * kernel that read a baked feel const now reads `sp.<field>`, and
   * writeSimParams() refills the buffer CPU-side each step from the
   * module's LIQUID_* vars — a uniform write is instant, no recompile.
   *
   * The boot self-tests still pass byte-identically: the uniform is
   * filled from the exact same LIQUID_* numbers the WGSL `${...}` literals
   * used, so the GPU sees the same values it always did.
   *
   * Derived / structural constants (LIQUID_DENSITY, LIQUID_INV_DENSITY,
   * FIXED_SCALE, CELL, LIQUID_COLLIDE_RADIUS) stay baked `const`s — they
   * are not feel knobs (TUNING.md §2.1 marks them "don't set directly").
   *
   * vec4-packed for std140 alignment — 13 vec4 = 208 bytes (a multiple of
   * 16; each vec4 lands 16-byte aligned). Field map (mirrors the lane
   * order writeSimParams fills):
   *   grav    : (gravity, oilGravity, pressureStiff, oilPressureStiff)
   *   aer     : (aerBlur, aerDamp, oilAerBlur, oilAerDamp)
   *   bound   : (wallBounceIn, wallBounceEdge, floorFriction, wallFriction)
   *   oilBnd  : (oilWallBounceIn, oilWallBounceEdge, oilFloorFriction,
   *              oilWallFriction)
   *   g2pA    : (waterMotionScale, damping, oilDamping, aerThreshold)
   *   g2pB    : (oilAerThreshold, aerCoeff, oilAerCoeff, calm v24.145)
   *   coll    : (bounceWater, bounceOil, _pad, _pad)
   * The struct is shared; the `@binding` line is injected per-pipeline
   * (binding numbers differ per layout), exactly like GameParams.
   * -------------------------------------------------------------------- */
  var WGSL_SIM_PARAMS = /* wgsl */ `
struct SimParams {
  grav   : vec4<f32>,
  aer    : vec4<f32>,
  bound  : vec4<f32>,
  oilBnd : vec4<f32>,
  g2pA   : vec4<f32>,
  g2pB   : vec4<f32>,
  coll   : vec4<f32>,
  g2pC   : vec4<f32>,
  feel   : vec4<f32>,   // v25.41 — cohesion, airDrag, spare, spare
  bathA  : vec4<f32>,   // v25.56 bath: heatExchange, heatCool, heatBuoy, bathOn
  bathB  : vec4<f32>,   // v25.56 bath: heat-source rect x0, y0, x1, y1 (world px)
  bathC  : vec4<f32>,   // source target T, source rate, creek ground height, vertical reach
  quiet  : vec4<f32>,   // v26.53: low-energy visc, speed gate, shear gate, tail drag
  turb   : vec4<f32>,   // v26.54/55: eddy rate, px/s saturation, floorReach, kneeW
  local  : vec4<f32>,   // calmLocal, reachFloor, ledge inset, grain tick in sim seconds
  bowls  : array<vec4<f32>,5>, // x0, x1, lip y, catenary depth; zero disables
  thermalRect : vec4<f32>, // x0,y0,cell width,cell height
  thermalMeta : vec4<f32>, // enabled,mean Celsius,spare,spare
  thermalCells : array<vec4<f32>,72>, // Celsius,particle count,surface y,spare
};
fn bathThermalTap(cell:vec2i,weight:f32)->vec2f {
 let inside=all(cell>=vec2i(0)) && all(cell<vec2i(12,6));
 let safe=clamp(cell,vec2i(0),vec2i(11,5));
 let value=sp.thermalCells[u32(safe.y*12+safe.x)];
 let w=select(0.,weight,inside && value.y>0.);
 return vec2f(value.x*w,w);
}
fn bathThermalSample(p:vec2f,kind:u32)->vec2f {
 if(sp.thermalMeta.x<0.5 || kind>=5u){return vec2f(0.);}
 let cell=vec2i(floor((p-sp.thermalRect.xy)/sp.thermalRect.zw));
 if(cell.x<0 || cell.x>=12 || cell.y<0 || cell.y>=6){return vec2f(0.);}
 let value=sp.thermalCells[u32(cell.y*12+cell.x)];
 if(value.y<4. || p.y<value.z-4.){return vec2f(0.);}
 let centre=(p-sp.thermalRect.xy)/sp.thermalRect.zw-vec2f(0.5);
 let base=vec2i(floor(centre));let fraction=fract(centre);
 // Four explicit taps keep this particle hot path free of dynamic loops.
 let a=bathThermalTap(base,(1.-fraction.x)*(1.-fraction.y));
 let b=bathThermalTap(base+vec2i(1,0),fraction.x*(1.-fraction.y));
 let c=bathThermalTap(base+vec2i(0,1),(1.-fraction.x)*fraction.y);
 let d=bathThermalTap(base+vec2i(1,1),fraction.x*fraction.y);
 let sum=a+b+c+d;
 let temperature=select(value.x,sum.x/max(sum.y,0.000001),sum.y>0.);
 return vec2f(clamp((temperature-sp.thermalMeta.y)*600.*0.00035,-18.,18.),max(0.,temperature-20.)/40.);
}
fn bowlSurface(b:vec4f,x:f32)->vec2f {
 let t=clamp((x-b.x)/(b.y-b.x)*2.-1.,-1.,1.);
 let depth=b.w*(1.-(cosh(2.*t)-1.)/(cosh(2.)-1.));
 let slope=-b.w*4.*sinh(2.*t)/((b.y-b.x)*(cosh(2.)-1.));
 return vec2f(b.z+depth,slope);
}
fn bowlSolid(x:f32,y:f32)->bool {
 for(var i=0;i<5;i++){
  let b=sp.bowls[i];if(b.w<=0. || x<b.x || x>b.y || y<b.z-16. || y>b.z+b.w+32.){continue;}
  let surface=bowlSurface(b,x);if(y>=surface.x-3.*sqrt(1.+surface.y*surface.y)){return true;}
 }return false;
}
fn bowlProject(point:vec4f,r:f32)->vec4f {
 var q=point;
 for(var i=0;i<5;i++){
  let b=sp.bowls[i];if(b.w<=0. || q.x<b.x || q.x>b.y || q.y<b.z-16. || q.y>b.z+b.w+32.){continue;}
  for(var iteration=0;iteration<4;iteration++){
   let surface=bowlSurface(b,q.x);let normal=normalize(vec2f(surface.y,-1.));
   let depth=(q.y-surface.x)/sqrt(1.+surface.y*surface.y)+r+3.;
   if(depth<=0.){break;}q=vec4f(q.xy+normal*depth,q.zw-normal*min(0.,dot(q.zw,normal)));
  }
 }return q;
}
`;
  // Per-pipeline SimParams binding line. The struct above is shared but
  // the binding index differs per bind-group layout, so the decl is
  // injected separately (same pattern as gameBindGrid for GameParams).
  function simBind(binding) {
    return '\n@group(0) @binding(' + binding +
      ') var<uniform> sp : SimParams;\n';
  }

  /* gridWake — the per-cell game-coupled velocity perturbation. Ports the
   * CPU liquidApplyPlayerGridWake + liquidApplyRocketGridWake +
   * liquidApplyExplosionGridWake, called by gridUpdate once a cell's
   * resolved velocity is known. The cell-centre world position is
   * (gx+0.5)*CELL — the CPU passes liquidCellGX/GY which equal the dense
   * cell's grid coords. All three only ADD to cellVelX/cellVelY, so the
   * Stage-4 velocity+gravity core is untouched.
   *
   * Faithful-port notes:
   *  - player wake: cancel inward relative motion on the hull and
   *    turn bulk water around immersed metal, matching the CPU solver.
   *  - rocket wake: per-nozzle cone push along the exhaust direction.
   *    v15.1 — the CPU's liquidLineClear terrain occlusion test is now
   *    ported too (wakeLineClear + the terrain mask at binding 12, with
   *    TERRAIN_HALO widened to cover the plume reach); jets no longer
   *    push water through solid ground into ponds below.
   *  - explosions: travelling impulses in the mined openings, plus the
   *    original radial wakes for slime dissolution and combat.
   * gp is the P2GParams uniform, gameP the GameParams uniform; CELL is the
   * WGSL_GAME_PARAMS const (the grid2 prelude does not define it). */
  /* v15.1 — wake terrain occlusion. The CPU liquidApplyRocketGridWake runs
   * a liquidLineClear line-of-sight test per cell so the plume cannot push
   * water through solid ground; the Stage-8 GPU port omitted it (the
   * grid-update layout could not spare a storage buffer at the old 8-floor,
   * left as a TODO) — the owner-visible bug: jets energising water THROUGH
   * solid blocks into ponds below. The layout now binds the terrain mask at
   * binding 12 (the GPU path already requires 9+ storage buffers via P2G),
   * and TERRAIN_HALO grew to 6 tiles so the mask actually covers the walls
   * between a nozzle and any cell the plume can reach (out-of-rect samples
   * read non-solid). Same probe as the boundary/collide kernels; the march
   * mirrors the CPU literal (14 px steps, endpoints excluded).
   */
  // Shared by water, settling grains and both surface render passes.
  // Pixel coordinates in a 32px block index its open bits, never the
  // middle of the tile. The common uncut case needs no extra buffer read.
  function terrainBoreWGSL(uniform, mask) {
    return `
fn partialTile(idx : u32) -> bool {
  if (${uniform}.boreWords == 0u) { return false; }
  let cuts = ${mask}[${uniform}.boreWords + (idx >> 5u)];
  return ((cuts >> (idx & 31u)) & 1u) != 0u;
}
fn boreOpen(idx : u32, p : vec2f) -> bool {
  let words = ${uniform}.boreWords;
  if (words == 0u) { return false; }
  let groupIndex = idx >> 5u;
  let cuts = ${mask}[words + groupIndex];
  let bit = 1u << (idx & 31u);
  if ((cuts & bit) == 0u) { return false; }
  let start = ${mask}[2u * words + groupIndex] + 32u * countOneBits(cuts & (bit - 1u));
  let pixel = vec2u(floor(p)) & vec2u(31u);
  return ((${mask}[start + pixel.y] >> pixel.x) & 1u) != 0u;
}
`;
  }

  var WGSL_WAKE_TERRAIN = /* wgsl */ `
@group(0) @binding(12) var<storage, read> terrainMask : array<u32>;

fn wakeSolidAt(px : f32, py : f32) -> bool {
  let oc   = bitcast<i32>(gp.tileOrigC);
  let orow = bitcast<i32>(gp.tileOrigR);
  let tc = i32(floor(px / gp.worldTile)) - oc;
  let tr = i32(floor(py / gp.worldTile)) - orow;
  if (tc < 0 || tr < 0 || tc >= i32(gp.tileW) || tr >= i32(gp.tileH)) {
    return false;
  }
  let idx  = u32(tr) * gp.tileW + u32(tc);
  let word = terrainMask[idx >> 5u];
  return ((word >> (idx & 31u)) & 1u) != 0u && !boreOpen(idx, vec2f(px,py));
}
${terrainBoreWGSL('gp', 'terrainMask')}

// CPU liquidLineClear: sample the open segment every ~14 px (endpoints
// excluded); any solid sample blocks the wake. Plume reach is <= 176 px,
// so this is at most ~12 samples for a cell already inside the cone.
fn wakeLineClear(x0 : f32, y0 : f32, x1 : f32, y1 : f32) -> bool {
  let dx = x1 - x0;
  let dy = y1 - y0;
  let dist = sqrt(dx * dx + dy * dy);
  let steps = max(1.0, ceil(dist / 14.0));
  var i : f32 = 1.0;
  loop {
    if (i >= steps) { break; }
    let t = i / steps;
    if (wakeSolidAt(x0 + dx * t, y0 + dy * t)) { return false; }
    i = i + 1.0;
  }
  return true;
}
`;

  var WGSL_GRID_WAKE = /* wgsl */ `
// Two cells of water or snow overhead shelter the bulk of the pool.
// Read the immutable mass scatter, never a neighbour's in-flight velocity.
fn airExposure(c : u32) -> f32 {
  if (c < 2u * gp.gridW) { return 1.; }
  let cover = f32(atomicLoad(&cellMass[c - 2u * gp.gridW])) / FIXED_SCALE;
  return 1. - smoothstep(.25, 3.5, cover);
}

fn gridWake(c : u32, cgx : i32, cgy : i32, cellM : f32, oil : f32) {
  let wx = (f32(cgx) + 0.5) * CELL;
  let wy = (f32(cgy) + 0.5) * CELL;
  let stepDt = gp.stepDt;

  // No through-flow on the moving surface. In bulk water the nearby
  // pressure disturbance turns the stream around the shoulders and
  // closes behind the cab (local potential flow around a cylinder).
  let at=vec2f(wx,wy);
  let wet=gameP.motion.x;
  let band=select(1.6,19.,wet>.025);
  if(gameP.player.x>.5 && gameP.rigMeta.x>=3. &&
      all(at>=gameP.rigBounds.xy-vec2f(band)) && all(at<=gameP.rigBounds.zw+vec2f(band))){
    let q=minerContact(at);
    let pv=minerMotion(q.point);
    let speed=length(pv);
    if(speed<=8.){
      if(q.distance<=0. && gameP.rocket.x<.5){
        cellVelX[c]=0.;cellVelY[c]=0.;
      }
    }else if(q.distance<band){
      let scale=stepDt/CELL*gameP.motion.w;
      var v=vec2f(cellVelX[c],cellVelY[c]);
      let gate=smoothstep(8.,62.,speed);
      if(q.distance>0. && wet>.025){
        let mass=f32(atomicLoad(&cellMass[c]))/FIXED_SCALE;
        let coverage=smoothstep(.2,2.2,mass)*smoothstep(.025,.42,wet);
        let arm=at-(gameP.rigBounds.xy+gameP.rigBounds.zw)*.5;
        let r2=max(1.,dot(arm,arm));
        let strength=gate*coverage*(1.-smoothstep(6.,19.,q.distance));
        if(strength>0. && wakeLineClear(q.point.x,q.point.y,wx,wy)){
          // Water closing behind the receding side has a longer
          // return path than the pressure shoulder ahead of the hull.
          let trailing=smoothstep(-.25,.7,-dot(arm,pv)*inverseSqrt(r2)/speed);
          let wrap=(2.*dot(arm,pv)/r2*arm-pv)*min(1.,(103.+120.*trailing)/r2)*scale;
          let slip=smoothstep(0.,.65*speed*scale,length(v-pv*scale));
          let blend=1.-exp(-stepDt*(32.+20.*trailing)*strength*slip);
          v+=blend*(wrap-v);
        }
      }
      let wall=dot(pv,q.normal)*scale;
      let flow=dot(v,q.normal);
      let share=gate*clamp((1.6-q.distance)/2.5,0.,1.);
      v+=q.normal*(clamp(wall-flow,0.,PLAYER_EJECT*scale)*share);
      cellVelX[c]=v.x;cellVelY[c]=v.y;
    }
  }

  // --- guest wake (v26.14): touching rings form one solid union. ---
  // First find the nearest face of each ring that contains this cell. If
  // that face exits into another guest, search every edge of the containing
  // rings and choose the closest point on the UNION exterior. The old loop
  // assigned cell velocity once per guest, so the last slot won and changing
  // host order periodically inverted the constraint. This block writes one
  // order-independent boundary condition exactly once.
  var guestInsideCount : i32 = 0;
  var bestD2 : f32 = 1e9;
  var bestPX : f32 = wx; var bestPY : f32 = wy;
  var bestVX : f32 = 0.0; var bestVY : f32 = 0.0;
  var bestGI : i32 = -1;
  for (var gi : i32 = 0; gi < ${GS_MAX_GUESTS}; gi = gi + 1) {
    if (!guestContainsPoint(gi, wx, wy)) { continue; }
    guestInsideCount = guestInsideCount + 1;
    let gB = gameP.guests[gi * 2 + 1];
    let gn = i32(gB.y);
    let gBase = gi * ${GS_RING};
    var gj = gn - 1;
    var ringD2 : f32 = 1e9;
    var ringPX : f32 = wx; var ringPY : f32 = wy;
    var ringVX : f32 = 0.0; var ringVY : f32 = 0.0;
    for (var ge : i32 = 0; ge < gn; ge = ge + 1) {
      let pa = gameP.guestPts[gBase + ge];
      let pb = gameP.guestPts[gBase + gj];
      let ex = pb.x - pa.x;
      let ey = pb.y - pa.y;
      let el2 = max(ex * ex + ey * ey, 1e-6);
      let et = clamp(((wx - pa.x) * ex + (wy - pa.y) * ey) / el2, 0.0, 1.0);
      let qx = pa.x + ex * et;
      let qy = pa.y + ey * et;
      let fvx = pa.z + (pb.z - pa.z) * et;
      let fvy = pa.w + (pb.w - pa.w) * et;
      let dq2 = (wx - qx) * (wx - qx) + (wy - qy) * (wy - qy);
      if (guestCandidateWins(dq2, qx, qy, fvx, fvy,
                             ringD2, ringPX, ringPY, ringVX, ringVY)) {
        ringD2 = dq2;
        ringPX = qx; ringPY = qy;
        ringVX = fvx; ringVY = fvy;
      }
      gj = ge;
    }
    if (guestCandidateWins(ringD2, ringPX, ringPY, ringVX, ringVY,
                           bestD2, bestPX, bestPY, bestVX, bestVY)) {
      bestD2 = ringD2;
      bestPX = ringPX; bestPY = ringPY;
      bestVX = ringVX; bestVY = ringVY;
      bestGI = gi;
    }
  }

  var needGuestUnion = guestInsideCount > 1;
  if (bestGI >= 0 && bestD2 > 1e-6) {
    let preDep = sqrt(bestD2);
    let preNX = (bestPX - wx) / preDep;
    let preNY = (bestPY - wy) / preDep;
    if (guestAnyContainsPoint(bestPX + preNX * 0.5,
                              bestPY + preNY * 0.5)) {
      needGuestUnion = true;
    }
  }

  if (needGuestUnion) {
    var unionD2 : f32 = 1e9;
    var unionPX : f32 = wx; var unionPY : f32 = wy;
    var unionVX : f32 = 0.0; var unionVY : f32 = 0.0;
    var unionGI : i32 = -1;
    for (var ui : i32 = 0; ui < ${GS_MAX_GUESTS}; ui = ui + 1) {
      if (!guestContainsPoint(ui, wx, wy)) { continue; }
      let uB = gameP.guests[ui * 2 + 1];
      let un = i32(uB.y);
      let uBase = ui * ${GS_RING};
      var uj = un - 1;
      for (var ue : i32 = 0; ue < un; ue = ue + 1) {
        let pa = gameP.guestPts[uBase + ue];
        let pb = gameP.guestPts[uBase + uj];
        uj = ue;
        let ex = pb.x - pa.x;
        let ey = pb.y - pa.y;
        let el2 = max(ex * ex + ey * ey, 1e-6);
        let et = clamp(((wx - pa.x) * ex + (wy - pa.y) * ey) / el2, 0.0, 1.0);
        let qx = pa.x + ex * et;
        let qy = pa.y + ey * et;
        let ddx = qx - wx;
        let ddy = qy - wy;
        let dq2 = ddx * ddx + ddy * ddy;
        if (dq2 < 1e-6) { continue; }
        let dl = sqrt(dq2);
        let nx = ddx / dl;
        let ny = ddy / dl;
        // Reject a face hidden inside any other slime. Only an exterior
        // sample can define the union boundary.
        if (guestAnyContainsPoint(qx + nx * 0.5, qy + ny * 0.5)) { continue; }
        let fvx = pa.z + (pb.z - pa.z) * et;
        let fvy = pa.w + (pb.w - pa.w) * et;
        if (guestCandidateWins(dq2, qx, qy, fvx, fvy,
                               unionD2, unionPX, unionPY, unionVX, unionVY)) {
          unionD2 = dq2;
          unionPX = qx; unionPY = qy;
          unionVX = fvx; unionVY = fvy;
          unionGI = ui;
        }
      }
    }
    // A valid union exterior should always exist for a finite collection of
    // closed rings. Keep the deterministic nearest-ring fallback if corrupt
    // geometry defeats the search so the cell still receives a safe bound.
    if (unionGI >= 0) {
      bestD2 = unionD2;
      bestPX = unionPX; bestPY = unionPY;
      bestVX = unionVX; bestVY = unionVY;
      bestGI = unionGI;
    }
  }

  if (bestGI >= 0) {
    let gA = gameP.guests[bestGI * 2];
    let gB = gameP.guests[bestGI * 2 + 1];
    let gdep = sqrt(bestD2);
    var gox : f32 = 0.0; var goy : f32 = -1.0;
    if (gdep > 0.001) {
      gox = (bestPX - wx) / gdep;
      goy = (bestPY - wy) / gdep;
    }
    // Motion-aware eviction survives as a direction correction only. While
    // a guest moves fast, a trailing/crown exit becomes lateral so the
    // decompression term cannot lift water over a plunging body.
    let gmvx = gB.z;
    let gmvy = gB.w;
    let gspd = sqrt(gmvx * gmvx + gmvy * gmvy);
    if (gspd > 120.0) {
      let mvnx = gmvx / gspd;
      let mvny = gmvy / gspd;
      var latx = -mvny;
      var laty = mvnx;
      let sideD = (wx - gA.x) * latx + (wy - gA.y) * laty;
      if (sideD < 0.0) { latx = -latx; laty = -laty; }
      if (gox * mvnx + goy * mvny < -0.35) {
        gox = latx;
        goy = laty;
      }
    }
    // Cell velocity is displacement in grid cells per fixed substep; face
    // velocity and decompression are world px/s.
    let guestToGrid = stepDt / CELL;
    cellVelX[c] = (bestVX + gox * min(gdep, 10.0) * GUEST_PUSH) * guestToGrid;
    cellVelY[c] = (bestVY + goy * min(gdep, 10.0) * GUEST_PUSH) * guestToGrid;
  }

  // Snow receives the resolved air field instead of this liquid-only cone.
  // The second material-mass plane uses the same stencil as total mass;
  // pure liquid keeps a factor of exactly one, pure snow gets zero.
  // Aimable compressed air line. Clip the cone to real terrain, including
  // submerged ledges. rigMeta.yzw are zero on hosts without the attachment.
  if(gameP.rigMeta.w>.0) {
    let mouth=gameP.player.yz+vec2f(PLAYER_W*.5,6.);
    let aim=gameP.rigMeta.yz;
    let delta=vec2f(wx,wy)-mouth;
    let along=dot(delta,aim);
    let lateral=abs(dot(delta,vec2f(aim.y,-aim.x)));
    let width=13.+along*.19;
    if(along>=6. && along<215. && lateral<width && wakeLineClear(mouth.x,mouth.y,wx,wy)){
      let pressure=gameP.rigMeta.w*(1.-along/215.)*(1.-lateral/width);
      let gust=aim*pressure*2650.*stepDt/CELL;
      cellVelX[c]+=gust.x;cellVelY[c]+=gust.y;
    }
  }
  // Wind stress and gust pressure on the actual free surface. Match
  // liquidApplyWind in 070. Sheltered mine water sees neither force.
  let wind = gameP.wind.x;
  let depth = wy - gameP.wind.z;
  if (wind != 0. && depth < 64.) {
    let skin = airExposure(c);
    if (skin > 0.) {
      let snow = f32(atomicLoad(&cellOilMass[c + ${GRID_MAX_CELLS}u])) / FIXED_SCALE;
      let share = 1. - oil - snow / cellM;
      if (share > 0. && (depth <= 0. || wakeLineClear(wx,gameP.wind.z-2.,wx,wy))) {
        let open = skin * share * (1. - smoothstep(18.,64.,depth));
        let spray = 1. - smoothstep(.35,2.,cellM);
        let strength = min(1.,abs(wind)/252.);
        let travel = gameP.wind.y;
        let ripple = .64*sin(.113*(wx-.25*travel)) + .36*sin(.241*(wx-.17*travel));
        let drift = wind * (.22 - .09*strength + .4*spray + .09*ripple) * stepDt / CELL;
        let drag = 1. - exp(-stepDt * open * sqrt(strength) * (7. - 3.*spray));
        cellVelX[c] += (drift - cellVelX[c]) * drag;
        cellVelY[c] += 195. * sqrt(strength) * open * (1.-spray) * ripple * stepDt * stepDt / CELL;
      }
    }
  }

  // --- rocket-plume wake: per-nozzle cone push along the exhaust dir ---
  if (gameP.rocket.x > 0.5) {
    let snowMass = f32(atomicLoad(&cellOilMass[c + ${GRID_MAX_CELLS}u])) / FIXED_SCALE;
    let liquidShare = 1.0 - min(1.0, snowMass / cellM);
    let intensity = gameP.rocket.y;
    let edx = gameP.rocket.z;
    let edy = gameP.rocket.w;
    let nCount = select(0, i32(gameP.counts.x), liquidShare > 0.0);
    var wakeVX : f32 = 0.0;
    var wakeVY : f32 = 0.0;
    for (var n : i32 = 0; n < nCount; n = n + 1) {
      let nz = gameP.nozzles[n];
      let dx = wx - nz.x;
      let dy = wy - nz.y;
      let along = dx * edx + dy * edy;
      if (along < -4.0 || along > 176.0) { continue; }   // TILE*5.5
      let alongPos = max(0.0, along);
      let cone = 13.0 + alongPos * 0.22;
      let side = (dx * edy - dy * edx) / cone;
      let radial = abs(side);
      if (radial > 1.5) { continue; }
      // v15.1 — terrain occlusion (CPU liquidLineClear parity): a solid
      // tile between the nozzle and this cell blocks the plume, so jets
      // no longer push water through the ground into ponds below.
      if (!wakeLineClear(nz.x, nz.y, wx, wy)) { continue; }
      var mouthBoost : f32 = 1.0;
      if (alongPos < 18.0) { mouthBoost = 1.35; }
      let reach = 1. - alongPos / 176.;
      let falloff = reach * max(0., 1. - radial) * mouthBoost;
      let skin = airExposure(c);
      let core = 1. - (.96 - .5*skin) * smoothstep(8.,65.,alongPos);
      // Entrain toward a finite exhaust speed. A second nozzle can
      // cover more water without doubling the velocity of the first.
      let ax=vec2f(edx,edy);
      let off=vec2f(dx,dy)-ax*along;
      let axis=normalize(ax+off*(.43/cone));
      let v=vec2f(cellVelX[c]+wakeVX,cellVelY[c]+wakeVY);
      let speed=(165.+120.*intensity)/(1.+alongPos*.023);
      let transfer=1.-exp(-stepDt*20.*intensity*falloff*core*liquidShare);
      let kick=transfer*max(0.,speed*stepDt/CELL-dot(axis,v));
      wakeVX+=axis.x*kick;wakeVY+=axis.y*kick;
      // Deflect the jet along the free surface, lifting both shoulders.
      // Approach a target velocity so holding thrust cannot stack impulses.
      let rim = skin * smoothstep(.2,.85,edy) * smoothstep(.06,.62,radial) * (1.-smoothstep(.65,1.5,radial));
      if (rim > 0.) {
        let turn = 1. - exp(-stepDt * 11. * intensity * reach * rim * liquidShare);
        let sweep = speed * stepDt / CELL;
        let lift = .45 + .34 * sin(25.*gameP.wind.w - .19*alongPos + 3.*side);
        wakeVX += ((.65*sign(side) + edx) * sweep - cellVelX[c] - wakeVX) * turn;
        wakeVY += (-lift * sweep * smoothstep(.3,2.,cellM) - cellVelY[c] - wakeVY) * turn;
      }
    }
    cellVelX[c] = cellVelX[c] + wakeVX;
    cellVelY[c] = cellVelY[c] + wakeVY;
  }

  // --- charge front and other radial wakes ---
  let eCount = i32(gameP.counts.y);
  for (var e : i32 = 0; e < eCount; e = e + 1) {
    let ex = gameP.explos[e];
    let dx = wx - ex.x;
    let dy = wy - ex.y;
    let d2 = dx * dx + dy * dy;
    if (gameP.waves[e].y > 0.0) {
      if (d2 < ex.z * ex.z) {
        let units = stepDt / CELL;
        let v = vec2f(cellVelX[c],cellVelY[c]) / units;
        let kick = chargePush(u32(e),vec2f(dx,dy),v,gameP.waves[e].w,0.0) * units;
        cellVelX[c] += kick.x;
        cellVelY[c] += kick.y;
      }
      continue;
    }
    let r = ex.z * 1.15;
    if (d2 > r * r || d2 <= 0.0001) { continue; }
    let d = sqrt(d2);
    let k = 1.0 - d / r;
    let blast = ex.w * k * stepDt / CELL;
    cellVelX[c] = cellVelX[c] + dx / d * blast;
    cellVelY[c] = cellVelY[c] + dy / d * blast - 90.0 * k * stepDt / CELL;
  }
}
`;

  /* 1. clearDV — zero the cellDVX/cellDVY pressure-impulse accumulators
   *    over the active grid before the pressure scatter. One thread per
   *    cell. (cellVX/cellVY momentum stays — it carries the P2G result.)
   *    Runs on the pressure layout. */
  var WGSL_DV_CLEAR = /* wgsl */ `
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid : vec3<u32>) {
  let i = gid.x;
  if (i >= gp.cells) { return; }
  atomicStore(&cellDVX[i], 0);
  atomicStore(&cellDVY[i], 0);
  atomicStore(&cellHeat[i], 0);
}
`;

  // v25.56 BATH B1 (pressure layout). heatNormalize: mass-normalize the
  // heat field right after gridPressure splats it (the aeration pattern);
  // no-op unless bath is on. The sparse clear body re-zeroes cellHeat at
  // the same points the other bind-group shares clear theirs (clearPrev +
  // runSparseEndClear); the dense chain clears it in clearDV above.
  var WGSL_HEAT_NORMALIZE_BODY = /* wgsl */ `
  if (c >= gp.cells) { return; }
  if (sp.bathA.w < 0.5) { return; }
  let m = f32(atomicLoad(&cellMass[c])) / FIXED_SCALE;
  if (m > 0.0) {
    let h = f32(atomicLoad(&cellHeat[c])) / FIXED_SCALE;
    atomicStore(&cellHeat[c], encodeFx(h / m));
  }
`;
  var WGSL_HEAT_CLEAR_SPARSE_BODY = /* wgsl */ `
  if (c >= gp.cells) { return; }
  atomicStore(&cellHeat[c], 0);
`;

  /* 2. gridPressure — one thread per particle. A faithful port of the CPU
   *    liquidApplyGridPressure:
   *      - awake-only: frozen OR sleeping particles are skipped (the CPU
   *        `if (liquidFrozen[i] || liquidSleeping[i]) continue`).
   *      - re-derive the 3x3 quadratic-B-spline stencil exactly as P2G
   *        does (recompute lx/ly, base cell, dx/dy, the 6 weights) —
   *        the CPU reuses P2G's cached liquidDX/W/Nbrs, but the particle
   *        has not moved between P2G and pressure so a recompute is
   *        bit-identical.
   *      - gather: density += w*cellMass, aeration += w*cellAeration over
   *        the 9 stencil cells (cellMass / cellAeration decoded from
   *        fixed point).
   *      - store density into aux.x; advance aux.y (aeration) with the
   *        damp/blur lerp — oil and water use separate constants.
   *      - weakly-compressible pressure: p = (density/DENSITY - 1)*stiff,
   *        clamped >= 0; coeff = (1/density)*4*(-pressure); the per-axis
   *        impulse is coeff*dx, coeff*dy.
   *      - scatter: cellDVX -= w*coeffx-term, cellDVY -= w*coeffy-term,
   *        the corner terms expanding the CPU's cxm/cxp/cym/cyp folds.
   *        Each contribution is quantized + atomicAdd'd into the fixed-
   *        point impulse accumulators.
   *    The 1-cell grid margin keeps the whole 3x3 in [0, cells) so the
   *    dense cell index needs no clamp. */
  var WGSL_GRID_PRESSURE = /* wgsl */ `
// Scatter one stencil-corner pressure impulse into the fixed-point
// accumulators: cellDVX -= w*ix, cellDVY -= w*iy.
fn scatterDV(cell : u32, w : f32, ix : f32, iy : f32) {
  atomicAdd(&cellDVX[cell], encodeFx(-(w * ix)));
  atomicAdd(&cellDVY[cell], encodeFx(-(w * iy)));
}

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid : vec3<u32>) {
  let i = gid.x;
  if (i >= gp.count) { return; }
  let fl = flag[i];
  if (((fl & 3u) | ((fl >> 4u) & 4u)) == 5u) { return; } // independent grain contacts
  // flag bitpack: type[0:1,6] origin[2:3] sleeping[4] frozen[5] rest[8:23].
  let sleeping = (fl >> 4u) & 1u;
  let frozen   = (fl >> 5u) & 1u;
  if (frozen != 0u || sleeping != 0u) { return; }

  let ox = bitcast<i32>(gp.originX);
  let oy = bitcast<i32>(gp.originY);

  let pp = pos[i];
  let lx = pp.x * gp.invCell;
  let ly = pp.y * gp.invCell;
  let gx = i32(floor(lx));
  let gy = i32(floor(ly));
  let dx = f32(gx) + 0.5 - lx;
  let dy = f32(gy) + 0.5 - ly;

  let wx0 = (dx + 0.5) * (dx + 0.5) * 0.5;
  let wx1 = 0.75 - dx * dx;
  let wx2 = (dx - 0.5) * (dx - 0.5) * 0.5;
  let wy0 = (dy + 0.5) * (dy + 0.5) * 0.5;
  let wy1 = 0.75 - dy * dy;
  let wy2 = (dy - 0.5) * (dy - 0.5) * 0.5;

  // Dense base cell; the 1-cell margin keeps the full 3x3 in range.
  let bx = gx - ox;
  let by = gy - oy;
  // v15.0 — stray guard (see the P2G scatter twin): never gather from or
  // scatter DV into wrapped cells for a particle outside the padded grid.
  if (bx < 1 || by < 1 || bx >= i32(gp.gridW) - 1 || by >= i32(gp.gridH) - 1) { return; }
  let row0 = (by - 1) * i32(gp.gridW) + bx;
  let row1 =  by      * i32(gp.gridW) + bx;
  let row2 = (by + 1) * i32(gp.gridW) + bx;
  // 9 stencil cells, row-major (matches the CPU liquidNbrs 0..8 order).
  var nbr : array<u32, 9>;
  nbr[0] = u32(row0 - 1); nbr[1] = u32(row0); nbr[2] = u32(row0 + 1);
  nbr[3] = u32(row1 - 1); nbr[4] = u32(row1); nbr[5] = u32(row1 + 1);
  nbr[6] = u32(row2 - 1); nbr[7] = u32(row2); nbr[8] = u32(row2 + 1);
  var wgt : array<f32, 9>;
  wgt[0] = wx0 * wy0; wgt[1] = wx1 * wy0; wgt[2] = wx2 * wy0;
  wgt[3] = wx0 * wy1; wgt[4] = wx1 * wy1; wgt[5] = wx2 * wy1;
  wgt[6] = wx0 * wy2; wgt[7] = wx1 * wy2; wgt[8] = wx2 * wy2;

  // Gather density + aeration from the 9 cells (decode from fixed point).
  var density  : f32 = 0.0;
  var aeration : f32 = 0.0;
  for (var s : u32 = 0u; s < 9u; s = s + 1u) {
    let c = nbr[s];
    let w = wgt[s];
    density  = density  + w * (f32(atomicLoad(&cellMass[c]))     / FIXED_SCALE);
    aeration = aeration + w * (f32(atomicLoad(&cellAeration[c])) / FIXED_SCALE);
  }

  let oil = ((fl & 3u) | ((fl >> 4u) & 4u)) == 1u;
  // v14.26 — feel consts from the SimParams uniform (sp.aer / sp.grav).
  let aerDamp = select(sp.aer.y, sp.aer.w, oil);
  let aerBlur = select(sp.aer.x, sp.aer.z, oil);
  let drySnow = ((fl & 3u) | ((fl >> 4u) & 4u)) == 5u;
  let stiff = select(select(sp.grav.z, sp.grav.w, oil), f32(${LIQUID_SNOW_STIFF}), drySnow);

  // v24.182 — clamp the density blow-up before it feeds aux.x + the pressure
  // (anti-runaway cap; LIQUID_DENS_CAP, edit2 sluice 010-constants).
  density = min(density, f32(${LIQUID_DENS_CAP}));
  // density -> aux.x; advance aeration -> aux.y (damp/blur lerp).
  let oldAer = aux[i].y;
  let newAer = aerDamp * (oldAer + (aeration - oldAer) * aerBlur);
  aux[i].x = density;
  aux[i].y = newAer;

  // Weakly-compressible pressure. v25.41 — DETACHMENT COHESION: the old
  // non-negative clamp made the EOS a one-way spring (push when
  // over-packed, never pull), so a thin pond's surface could only ever
  // SPIT particles — the shallow "popcorn". Water leaving the body
  // (dn < 0.7, ramping to full pull by 0.4) now feels a small negative
  // pressure that hauls it back = surface tension at the skin. CRITICAL:
  // the bulk fluctuation band (dn 0.7-1.0) keeps the EXACT old zero clamp
  // — measured: a flat -0.25·stiff floor there is a tensile instability
  // (attraction amplifies density noise; the test pond exploded to the
  // 600 px/s cap within seconds). Oil keeps the old clamp everywhere.
  // sp.feel.x = 0 restores the exact old behavior.
  var pressure = (density / select(LIQUID_DENSITY, f32(${LIQUID_SNOW_DENSITY}), drySnow) - 1.0) * stiff;
  // v26.55: KNEE HINGE (sp.turb.w = hinge width in density-ratio units;
  // 0 = the exact legacy hard knee). The one-sided EOS is a RECTIFIER at
  // the free surface: density-aliasing noise around d = rest only ever
  // produces outward kicks, which is the inexhaustible pump behind the
  // eternal shallow-film fizz. Measured: no downstream velocity sink can
  // beat it (a 40 percent rest brake, a 3.75x tail drag, and an eddy gate
  // reaching to 1.6 px/s all left the 8 px/s equilibrium untouched, flat).
  // The C1 quadratic hinge over 0 < x < w makes near-knee kicks
  // quadratically small while x >= w keeps the exact linear slope (offset
  // by the constant w/2 the hinge absorbs, which cancels out of the
  // hydrostatic gradient). Water only; oil keeps the hard knee.
  let kneeW = sp.turb.w;
  if (kneeW > 0.0 && !oil && !drySnow && pressure > 0.0) {
    let xg = density / LIQUID_DENSITY - 1.0;
    if (xg < kneeW) { pressure = stiff * xg * xg / (2.0 * kneeW); }
    else            { pressure = stiff * (xg - kneeW * 0.5); }
  }
  if (pressure < 0.0) {
    let dnR = density / LIQUID_DENSITY;
    var ck = (0.7 - dnR) * ${1 / 0.3};
    ck = clamp(ck, 0.0, 1.0);
    let coh = select(sp.feel.x, 0.0, oil || drySnow);
    pressure = (-(coh * stiff)) * ck;
  }
  if (density <= 0.0) { pressure = 0.0; }
  var volume : f32 = 0.0;
  if (density > 0.0) { volume = 1.0 / density; }
  let coeff  = volume * 4.0 * (-pressure);
  let coeffx = coeff * dx;
  let coeffy = coeff * dy;

  // Scatter the pressure impulse into the 9 stencil cells. The corner
  // impulse expands the CPU cxm/cxp/cym/cyp folds:
  //   col -1 -> coeffx - coeff,  col 0 -> coeffx,  col +1 -> coeffx + coeff
  //   row -1 -> coeffy - coeff,  row 0 -> coeffy,  row +1 -> coeffy + coeff
  if (coeff != 0.0) {
    let cxm = coeffx - coeff;
    let cxp = coeffx + coeff;
    let cym = coeffy - coeff;
    let cyp = coeffy + coeff;
    scatterDV(nbr[0], wgt[0], cxm,    cym);
    scatterDV(nbr[1], wgt[1], coeffx, cym);
    scatterDV(nbr[2], wgt[2], cxp,    cym);
    scatterDV(nbr[3], wgt[3], cxm,    coeffy);
    scatterDV(nbr[4], wgt[4], coeffx, coeffy);
    scatterDV(nbr[5], wgt[5], cxp,    coeffy);
    scatterDV(nbr[6], wgt[6], cxm,    cyp);
    scatterDV(nbr[7], wgt[7], coeffx, cyp);
    scatterDV(nbr[8], wgt[8], cxp,    cyp);
  }

  // v25.56 BATH B1: splat this particle's heat (flag bits 24:31, raw
  // 0..255) into the cell field; heatNormalize divides by mass next.
  // Zero heat adds nothing, so the non-bath path is byte-identical.
  if (sp.bathA.w > 0.5) {
    let tmpFx = f32((fl >> 24u) & 0xffu);
    if (tmpFx > 0.0) {
      for (var s : u32 = 0u; s < 9u; s = s + 1u) {
        atomicAdd(&cellHeat[nbr[s]], encodeFx(wgt[s] * tmpFx));
      }
    }
  }
}
`;

  /* 3. gridUpdate — one thread per cell. Ports the velocity+gravity core
   *    of the CPU liquidUpdateGrid. No atomics: each cell is written
   *    exactly once.
   *      - empty cell (mass <= 0): cellVelX/Y = 0.
   *      - else: invm = 1/mass; oilK = cellOilMass/mass; gravity lerps
   *        water<->oil by oilK. Resolved velocity is
   *          vx = (cellVX + cellDVX) * invm
   *          vy = (cellVY + cellDVY) * invm + grav
   *        where cellVX/VY is the Stage-3 momentum, cellDVX/DVY the
   *        Stage-4 pressure impulse, both decoded from fixed point, and
   *          grav = (LIQUID_GRAVITY + (OIL-WATER)*oilK) * stepDt^2 / cell.
   *    DEFERRED (NOT ported here — clear TODO markers):
   *      - the tile-boundary reflection + floor/wall friction block: it
   *        needs the terrain solidity mask. DONE (v14.3) — the separate
   *        gridBoundary kernel; see WGSL_GRID_BOUNDARY.
   *      - liquidApplyPlayerGridWake / RocketGridWake / ExplosionGridWake:
   *        they need live game state (player, rocket, explosions).
   *        // TODO Stage 8
   *    The Stage-4 kernel is the verifiable velocity+gravity core; the
   *    deferred pieces only ever ADD to the resolved velocity, so wiring
   *    them in later does not disturb this kernel's structure.
   *
   *    Stage 8 — the player/rocket/explosion wakes ARE now wired in:
   *    gridWake() (WGSL_GRID_WAKE, the GameParams uniform) runs after the
   *    resolved velocity is known, exactly where the CPU liquidUpdateGrid
   *    calls the three liquidApply*GridWake functions. Each cell's dense
   *    grid coords (the CPU's liquidCellGX/GY) are recovered from the flat
   *    cell index. v14.3 — the tile-boundary reflection + friction tail is
   *    now ported too, as the separate gridBoundary kernel. */
  // v15.0 — split into helpers + body so the dense and sparse pipelines
  // assemble the SAME physics text behind their two entries (see
  // cellEntryDense / cellEntrySparse); zero drift between the paths.
  var WGSL_GRID_UPDATE_HELPERS = /* wgsl */ `
// v24.115 — raw resolved velocity of a cell, recomputed from the P2G /
// pressure accumulators (NOT from cellVelX/Y, so the viscosity gather
// below is race-free: every thread reads only kernel INPUTS). Returns
// (vx, vy, 1) for a massy cell, (0, 0, 0) for an empty one.
fn rawCellVel(n : u32) -> vec3<f32> {
  let nm = f32(atomicLoad(&cellMass[n])) / FIXED_SCALE;
  if (nm <= 0.0) { return vec3<f32>(0.0, 0.0, 0.0); }
  let ninv  = 1.0 / nm;
  let nOilK = (f32(atomicLoad(&cellOilMass[n])) / FIXED_SCALE) * ninv;
  let nGrav = (sp.grav.x + (sp.grav.y - sp.grav.x) * nOilK) *
              (gp.stepDt * gp.stepDt * gp.invCell);
  let nvx = (f32(atomicLoad(&cellVX[n])) / FIXED_SCALE +
             f32(atomicLoad(&cellDVX[n])) / FIXED_SCALE) * ninv;
  let nvy = (f32(atomicLoad(&cellVY[n])) / FIXED_SCALE +
             f32(atomicLoad(&cellDVY[n])) / FIXED_SCALE) * ninv + nGrav;
  return vec3<f32>(nvx, nvy, 1.0);
}

// v26.54: same recompute, but returning mass in .z (0 = empty) so the
// eddy exchange below can weight each pair by the harmonic mass mean.
// Kept as a separate helper so the legacy viscosity gather above stays
// textually and numerically untouched. Unlike rawCellVel this MIRRORS
// the gridUpdate shock limiter (sp.feel.z) on the pressure impulse: the
// exchange must see the same capped dv the cell's own velocity uses, or
// it transports uncapped one-substep pressure spikes around the limiter
// and re-seeds the exact popcorn the limiter exists to kill (measured:
// a strong exchange rate turned a resting film's 12 px/s boil into 56).
fn rawCellVelM(n : u32) -> vec3<f32> {
  let nm = f32(atomicLoad(&cellMass[n])) / FIXED_SCALE;
  if (nm <= 0.0) { return vec3<f32>(0.0, 0.0, 0.0); }
  let ninv  = 1.0 / nm;
  let nOilK = (f32(atomicLoad(&cellOilMass[n])) / FIXED_SCALE) * ninv;
  let nGrav = (sp.grav.x + (sp.grav.y - sp.grav.x) * nOilK) *
              (gp.stepDt * gp.stepDt * gp.invCell);
  var ndx = f32(atomicLoad(&cellDVX[n])) / FIXED_SCALE;
  var ndy = f32(atomicLoad(&cellDVY[n])) / FIXED_SCALE;
  if (sp.feel.z > 0.0) {
    let dvCapN = sp.feel.z * gp.stepDt * gp.invCell * nm;
    let dvL2 = ndx * ndx + ndy * ndy;
    if (dvL2 > dvCapN * dvCapN) {
      let dvSc = dvCapN / sqrt(dvL2);
      ndx = ndx * dvSc;
      ndy = ndy * dvSc;
    }
  }
  let nvx = (f32(atomicLoad(&cellVX[n])) / FIXED_SCALE + ndx) * ninv;
  let nvy = (f32(atomicLoad(&cellVY[n])) / FIXED_SCALE + ndy) * ninv + nGrav;
  return vec3<f32>(nvx, nvy, nm);
}

// v26.54: one eddy-exchange pair term. Momentum-conserving by
// construction: the harmonic mass mean mu = m_i*m_j/(m_i+m_j) and the
// disagreement gate are symmetric in (i, j) while (v_j - v_i) is
// antisymmetric, so cell j's kernel computes the exact opposite impulse
// and the pair's total momentum is unchanged. A heavy surge therefore
// PAYS for every bit of crest it entrains (the old free-entrainment
// blend fed a bore its own film), and the exchange strictly removes
// kinetic energy. The smoothstep engages on the PAIR's disagreement in
// world px/s: disordered churn saturates it, coherent translation
// carries none.
fn eddyPair(myM : f32, myVX : f32, myVY : f32, n : u32, pxPerStep : f32) -> vec2<f32> {
  let o = rawCellVelM(n);
  if (o.z <= 0.0) { return vec2<f32>(0.0, 0.0); }
  let dvx = o.x - myVX;
  let dvy = o.y - myVY;
  let mu = (myM * o.z) / (myM + o.z);
  let gate = smoothstep(sp.turb.y * 0.08, sp.turb.y, length(vec2<f32>(dvx, dvy)) * pxPerStep);
  return vec2<f32>(dvx, dvy) * (mu * gate);
}
`;

  var WGSL_GRID_UPDATE_BODY = /* wgsl */ `
  if (c >= gp.cells) { return; }
  let mass = f32(atomicLoad(&cellMass[c])) / FIXED_SCALE;
  if (mass > 0.0) {
    let invm    = 1.0 / mass;
    let oilMass = f32(atomicLoad(&cellOilMass[c])) / FIXED_SCALE;
    let oilK    = oilMass * invm;
    // Gravity lerps water<->oil by the cell's oil fraction. v14.26 — the
    // two gravities are live in the SimParams uniform (sp.grav.xy).
    let gravPx  = sp.grav.x + (sp.grav.y - sp.grav.x) * oilK;
    let gravScale = gp.stepDt * gp.stepDt * gp.invCell;
    let grav    = gravPx * gravScale;
    let momX = f32(atomicLoad(&cellVX[c]))  / FIXED_SCALE;
    let momY = f32(atomicLoad(&cellVY[c]))  / FIXED_SCALE;
    var dvX  = f32(atomicLoad(&cellDVX[c])) / FIXED_SCALE;
    var dvY  = f32(atomicLoad(&cellDVY[c])) / FIXED_SCALE;
    // v25.41 — SHOCK LIMITER (the popcorn quantum fix). The pressure
    // scatter is a per-substep impulse in per-step units, so ONE substep
    // can kick a cell 50-200 px/s off a single-frame density blip (grid
    // aliasing) — that spike IS the at-rest pop on shallow water. Cap the
    // per-substep velocity change a cell may receive from pressure
    // (sp.feel.z, px/s; 0 = off). Rest corrections (~2 px/s vs gravity)
    // never touch the cap; a sustained splash gradient re-earns it every
    // substep (feel.z x 120+/s of correction), so geysers survive — only
    // the one-substep spike dies. Unconditionally stabilizing: this only
    // ever REMOVES energy. edit2 the CPU fallback (070) + both fr() refs.
    let dvCap = sp.feel.z * gp.stepDt * gp.invCell * mass;
    if (sp.feel.z > 0.0) {
      let dvLen2 = dvX * dvX + dvY * dvY;
      if (dvLen2 > dvCap * dvCap) {
        let dvSc = dvCap / sqrt(dvLen2);
        dvX = dvX * dvSc;
        dvY = dvY * dvSc;
      }
    }
    var velX = (momX + dvX) * invm;
    var velY = (momY + dvY) * invm + grav;
    // v24.115 — grid viscosity (sp.coll.z): blend toward the massy
    // 4-neighbour average. v26.53 adds a separate quiet-shear contribution:
    // it exists only below smooth speed + neighbour-difference gates and in
    // water with at least two massy cardinal neighbours. Two is deliberate:
    // a one-cell-thick horizontal puddle has left/right support but failed the
    // old three-neighbour test. Wakes and terrain boundaries are applied after
    // this block, so a player/slime impact is not pre-damped.
    let visc = sp.coll.z;
    let quietVisc = sp.quiet.x;
    let turbVisc = sp.turb.x;
    if (visc > 0.0 || quietVisc > 0.0 || turbVisc > 0.0) {
      let col = c % gp.gridW;
      var nSum = vec3<f32>(0.0, 0.0, 0.0);
      if (col > 0u)             { nSum = nSum + rawCellVel(c - 1u); }
      if (col + 1u < gp.gridW)  { nSum = nSum + rawCellVel(c + 1u); }
      if (c >= gp.gridW)        { nSum = nSum + rawCellVel(c - gp.gridW); }
      if (c + gp.gridW < gp.cells) { nSum = nSum + rawCellVel(c + gp.gridW); }
      if (nSum.z > 0.0) {
        let nAvgX = nSum.x / nSum.z;
        let nAvgY = nSum.y / nSum.z;
        var viscEff = clamp(visc, 0.0, 0.95);
        // Grid velocity is cells moved this substep. Convert both the
        // absolute speed and neighbour delta back to world px/s so the
        // gates stay invariant under cell size and fixed-step tuning.
        let pxPerStep = 1.0 / max(gp.stepDt * gp.invCell, 0.000001);
        let shearPx = length(vec2<f32>(nAvgX - velX, nAvgY - velY)) * pxPerStep;
        if (quietVisc > 0.0 && nSum.z >= 2.0) {
          let speedPx = length(vec2<f32>(velX, velY)) * pxPerStep;
          let speedQuiet = 1.0 - smoothstep(sp.quiet.y * 0.4, sp.quiet.y, speedPx);
          let shearQuiet = 1.0 - smoothstep(sp.quiet.z * 0.3, sp.quiet.z, shearPx);
          let quietK = clamp(quietVisc * speedQuiet * shearQuiet * (1.0 - oilK), 0.0, 0.95);
          // Compose rather than add so the combined coefficient cannot
          // overshoot when a developer also enables the legacy viscosity.
          viscEff = 1.0 - (1.0 - viscEff) * (1.0 - quietK);
        }
        velX = velX + (nAvgX - velX) * viscEff;
        velY = velY + (nAvgY - velY) * viscEff;
        // v26.54 eddy dissipation: the inverse of the quiet shear gate,
        // standing in for the missing turbulent cascade. Each massy
        // neighbour pair exchanges momentum scaled by the harmonic mass
        // mean and a smoothstep on the PAIR's own disagreement (see
        // eddyPair), so boiling films, standing swirl and a bore's ragged
        // leading edge bleed fastest where they are most disordered while
        // coherent translation at any speed exchanges nothing. Unlike the
        // old average-blend idea this is momentum-conserving, so a surge
        // cannot entrain its crest for free. sp.turb.x is the exchange
        // rate per substep, sp.turb.y the pair disagreement (px/s) where
        // the gate saturates; zero is an exact no-op (boot self-tests
        // unchanged). Applied to the pre-blend velocity snapshot the
        // neighbours also see, then added onto the blended velocity.
        if (turbVisc > 0.0) {
          var ex = vec2<f32>(0.0, 0.0);
          let myV = rawCellVelM(c);
          if (col > 0u)             { ex = ex + eddyPair(mass, myV.x, myV.y, c - 1u, pxPerStep); }
          if (col + 1u < gp.gridW)  { ex = ex + eddyPair(mass, myV.x, myV.y, c + 1u, pxPerStep); }
          if (c >= gp.gridW)        { ex = ex + eddyPair(mass, myV.x, myV.y, c - gp.gridW, pxPerStep); }
          if (c + gp.gridW < gp.cells) { ex = ex + eddyPair(mass, myV.x, myV.y, c + gp.gridW, pxPerStep); }
          // Convert the pair sum into this cell's velocity change and cap
          // the total so stacked neighbours can never overshoot the
          // agreement point (stability at any tuned rate).
          var exK = turbVisc * (1.0 - oilK) / mass;
          let exLen2 = (ex.x * ex.x + ex.y * ex.y) * exK * exK;
          let agree2 = (shearPx / max(pxPerStep, 0.000001)) * (shearPx / max(pxPerStep, 0.000001));
          if (exLen2 > agree2 * 0.81 && exLen2 > 0.0) {
            exK = exK * sqrt(agree2 * 0.81 / exLen2);
          }
          velX = velX + ex.x * exK;
          velY = velY + ex.y * exK;
        }
      }
    }
    cellVelX[c] = velX;
    cellVelY[c] = velY;
    // Stage 8 — game-coupled wakes (player eject / rocket plume /
    // explosion blast). The cell's dense grid coords are recovered from
    // the flat index: cgx = c % gridW + originX, cgy = c / gridW + originY.
    let ox  = bitcast<i32>(gp.originX);
    let oy  = bitcast<i32>(gp.originY);
    let cgx = i32(c % gp.gridW) + ox;
    let cgy = i32(c / gp.gridW) + oy;
    gridWake(c, cgx, cgy, mass, oilK);
    // v14.3 — the tile-boundary reflection (bounceIn / bounceEdge) +
    // floor/wall friction tail of the CPU liquidUpdateGrid now runs as
    // the separate gridBoundary kernel, chained right after this one
    // (it needs the terrain mask; see WGSL_GRID_BOUNDARY).
  } else {
    cellVelX[c] = 0.0;
    cellVelY[c] = 0.0;
  }
`;
  var WGSL_GRID_UPDATE =
    WGSL_GRID_UPDATE_HELPERS + cellEntryDense(WGSL_GRID_UPDATE_BODY);

  // v15.0 — end-of-sub-step clear, grid2-layout share: zero the active
  // blocks' pressure impulses + resolved velocity (see the p2g share).
  var WGSL_CLEAR_GRID2_SPARSE_BODY = /* wgsl */ `
  if (c >= gp.cells) { return; }
  atomicStore(&cellDVX[c], 0);
  atomicStore(&cellDVY[c], 0);
  cellVelX[c] = 0.0;
  cellVelY[c] = 0.0;
`;

  /* ---- WGSL — grid boundary (Stage 4b, v14.3) ------------------------
   * gridBoundary ports the tail of the CPU liquidUpdateGrid: the tile-
   * boundary reflection + floor/wall friction applied to the resolved
   * cell velocity. The v14.0 port shipped gridUpdate without it (it was
   * left a TODO — it needs the terrain solidity mask, and the grid-update
   * bind group was already at the 8-storage-buffer floor). Its absence
   * let pressure scatter fire an undamped lateral jet along flat floors,
   * so settled water sheared into thin stratified "wine lines".
   *
   * Runs as the 4th grid2 kernel (clearDV -> pressure -> gridUpdate ->
   * gridBoundary), one thread per cell, on its own bind-group layout:
   * uniform + cellMass/cellOilMass (read — the empty-cell skip + the
   * oil/water lerp), cellVelX/cellVelY (read_write) and the terrain mask
   * (read). 5 storage buffers — within the 8-buffer floor.
   * -------------------------------------------------------------------- */
  // v15.0 — split into head (struct + bindings + terrain probes) and body
  // so the dense and sparse pipelines assemble the same physics text.
  var WGSL_GRID_BOUNDARY_HEAD = /* wgsl */ `
struct P2GParams {
  count     : u32,
  gridW     : u32,
  gridH     : u32,
  originX   : u32,
  originY   : u32,
  cells     : u32,
  stepDt    : f32,
  invCell   : f32,
  worldCols : f32,
  worldTile : f32,
  worldRows : f32,
  boreWords     : u32,
  tileOrigC : u32,
  tileOrigR : u32,
  tileW     : u32,
  tileH     : u32,
};
@group(0) @binding(0) var<uniform> gp : P2GParams;
@group(0) @binding(1) var<storage, read>       cellMass    : array<i32>;
@group(0) @binding(2) var<storage, read>       cellOilMass : array<i32>;
@group(0) @binding(3) var<storage, read_write> cellVelX    : array<f32>;
@group(0) @binding(4) var<storage, read_write> cellVelY    : array<f32>;
@group(0) @binding(5) var<storage, read>       terrainMask : array<u32>;
// v26.63: per-cell calm field, read by the lateral-reach locality.
@group(0) @binding(8) var<storage, read_write> calmCellB   : array<f32>;

const FIXED_SCALE : f32 = ${FIXED_SCALE};
const CELL        : f32 = ${LIQUID_CELL_DEFAULT};
// v14.26 — the boundary tunables (wall bounce + floor/wall friction, water
// and oil) are now live in the SimParams uniform sp (sp.bound / sp.oilBnd)
// instead of being baked here. The struct + binding are appended per-pipeline.

// Sample the uploaded terrain bitmask at a world-px point — the same
// probe the collide kernel uses. A point outside the rect reads non-solid.
fn terrainSolidAt(px : f32, py : f32) -> bool {
  if (bowlSolid(px,py)) { return true; }
  let oc   = bitcast<i32>(gp.tileOrigC);
  let orow = bitcast<i32>(gp.tileOrigR);
  let tc = i32(floor(px / gp.worldTile)) - oc;
  let tr = i32(floor(py / gp.worldTile)) - orow;
  if (tc < 0 || tr < 0 || tc >= i32(gp.tileW) || tr >= i32(gp.tileH)) {
    return false;
  }
  let idx  = u32(tr) * gp.tileW + u32(tc);
  let word = terrainMask[idx >> 5u];
  return ((word >> (idx & 31u)) & 1u) != 0u && !boreOpen(idx, vec2f(px,py));
}
${terrainBoreWGSL('gp', 'terrainMask')}

// Solidity of a grid cell — the CPU liquidGridWorldSolid: probe the tile
// at the cell centre, ((gx+0.5)*CELL, (gy+0.5)*CELL).
fn gridSolid(gx : i32, gy : i32) -> bool {
  return terrainSolidAt((f32(gx) + 0.5) * CELL, (f32(gy) + 0.5) * CELL);
}

// Four gridSolid probes with their mask words fetched together.
fn cellSolid4(gx : vec4<i32>, gy : vec4<i32>) -> vec4<bool> {
  let px = (vec4<f32>(gx) + 0.5) * CELL;
  let py = (vec4<f32>(gy) + 0.5) * CELL;
  let tc = vec4<i32>(floor(px / gp.worldTile)) - bitcast<i32>(gp.tileOrigC);
  let tr = vec4<i32>(floor(py / gp.worldTile)) - bitcast<i32>(gp.tileOrigR);
  let inside = (tc >= vec4<i32>(0)) & (tr >= vec4<i32>(0)) & (tc < vec4<i32>(i32(gp.tileW))) & (tr < vec4<i32>(i32(gp.tileH)));
  let index = select(vec4<u32>(0u), vec4<u32>(tr) * gp.tileW + vec4<u32>(tc), inside);
  let word = vec4<u32>(terrainMask[index.x >> 5u], terrainMask[index.y >> 5u], terrainMask[index.z >> 5u], terrainMask[index.w >> 5u]);
  var solid = inside & (((word >> (index & vec4<u32>(31u))) & vec4<u32>(1u)) != vec4<u32>(0u));
  if (gp.boreWords != 0u && any(solid)) {
    for (var lane = 0u; lane < 4u; lane++) {
      if (solid[lane] && boreOpen(index[lane], vec2f(px[lane], py[lane]))) { solid[lane] = false; }
    }
  }
  // Curved bath walls exist only in the bathhouse.
  if (sp.bowls[0].w > 0.0 || sp.bowls[1].w > 0.0 || sp.bowls[2].w > 0.0 || sp.bowls[3].w > 0.0 || sp.bowls[4].w > 0.0) {
    for (var lane = 0u; lane < 4u; lane = lane + 1u) { solid[lane] = solid[lane] || bowlSolid(px[lane], py[lane]); }
  }
  return solid;
}

// v26.64: is this row OPEN sideways from cell c0? Look up to 16 cells
// left and right at the row: hitting solid terrain confines that side;
// running out of water into open air opens it. The look is clamped to
// the active window (index arithmetic past the edge would wrap rows);
// the cap treats the unknown as confined, erring toward settling.
fn rowOpen(c0 : u32, cgx : i32, cgy : i32) -> bool {
  // Can this bed cell's row reach open air within 16 cells? Every rule
  // here guards a measured false-seed class (full history + numbers in
  // docs/game/TUNING.md v26.64; do not simplify without rereading it):
  // air = TWO consecutive cells whose TWO-ROW COLUMN SUM is under 3 of
  // the 4-per-cell rest (single-row reads see fake air in a pool's
  // naturally patchy contact row; a max() of the rows reads a wedge as
  // confined through its own 2-layer trail; one-cell gaps are wall-foot
  // starvation, not air), and the cell beyond must not be solid (a
  // painted wall's edge column is phantom air: centre outside the
  // paint, particles pushed out). v26.67 tried an 8-cell cap; it cut
  // the ledge drain rate to a quarter (fewer seeds, slower front), so
  // 16 stays.
  // v29.11.0: the walk is evaluated four cells at a time. A cell at k is
  // open air when k and k + 1 are both low and nothing solid lies within
  // k + 2, which is what the cell-by-cell walk decided. Bed cells near
  // the middle of a pool used to hold the pass up for 32 chained steps.
  let colW = c0 % gp.gridW;
  for (var side = -1; side <= 1; side = side + 2) {
    let cap = select(min(16u, gp.gridW - 1u - colW), min(16u, colW), side < 0);
    // Cells before the first solid one, looking no further than cap + 2.
    var free = 0u;
    for (; free < cap + 2u; free = free + 4u) {
      let wall = cellSolid4(vec4<i32>(cgx) + side * (vec4<i32>(i32(free)) + vec4<i32>(1, 2, 3, 4)), vec4<i32>(cgy));
      if (any(wall)) { free = free + select(select(select(3u, 2u, wall.z), 1u, wall.y), 0u, wall.x); break; }
    }
    free = min(free, cap + 2u);
    if (free < 3u) { continue; }
    // k + 2 <= free and k + 1 <= cap.
    let reach = min(cap, free - 1u);
    var carry = false;
    for (var k = 1u; k <= reach; k = k + 4u) {
      let at = vec4<u32>(vec4<i32>(i32(c0)) + side * vec4<i32>(i32(k), i32(k) + 1, i32(k) + 2, i32(k) + 3));
      let used = vec4<u32>(k, k + 1u, k + 2u, k + 3u) <= vec4<u32>(reach);
      let bed = vec4<f32>(vec4<i32>(cellMass[at.x], cellMass[at.y], cellMass[at.z], cellMass[at.w]));
      let above = at - vec4<u32>(gp.gridW);
      let upper = select(vec4<f32>(0.0), vec4<f32>(vec4<i32>(cellMass[above.x], cellMass[above.y], cellMass[above.z], cellMass[above.w])), at >= vec4<u32>(gp.gridW));
      let low = used & (bed + upper < vec4<f32>(3.0 * FIXED_SCALE)) & (bed < vec4<f32>(3.0 * FIXED_SCALE));
      if ((carry && low.x) || any(low.xyz & low.yzw)) { return true; }
      carry = low.w;
    }
  }
  return false;
}
`;

  var WGSL_GRID_BOUNDARY_BODY = /* wgsl */ `
  if (c >= gp.cells) { return; }
  // Empty cells: gridUpdate already zeroed their velocity, and the CPU
  // boundary block runs only inside its mass > 0 branch — skip them.
  let mass = f32(cellMass[c]) / FIXED_SCALE;
  if (mass <= 0.0) { return; }
  let oilMass = f32(cellOilMass[c]) / FIXED_SCALE;
  let oilK    = oilMass / mass;
  // Oil<->water lerp of the four boundary constants (CPU OIL_*_DLT folds).
  // v14.26 — water set in sp.bound.xyzw, oil set in sp.oilBnd.xyzw.
  let bounceIn   = sp.bound.x + (sp.oilBnd.x - sp.bound.x) * oilK;
  let bounceEdge = sp.bound.y + (sp.oilBnd.y - sp.bound.y) * oilK;
  let floorFric  = sp.bound.z + (sp.oilBnd.z - sp.bound.z) * oilK;
  let wallFric   = sp.bound.w + (sp.oilBnd.w - sp.bound.w) * oilK;

  // Cell grid coords — the same recovery gridUpdate uses for the wakes.
  let ox = bitcast<i32>(gp.originX);
  let oy = bitcast<i32>(gp.originY);
  let cgx = i32(c % gp.gridW) + ox;
  let cgy = i32(c / gp.gridW) + oy;

  var vx = cellVelX[c];
  var vy = cellVelY[c];
  if (gridSolid(cgx, cgy)) {
    // Cell centre is inside a solid tile — reflect both axes inward.
    vx = vx * (-bounceIn);
    vy = vy * (-bounceIn);
  } else {
    let around     = cellSolid4(vec4<i32>(cgx - 1, cgx + 1, cgx, cgx), vec4<i32>(cgy, cgy, cgy - 1, cgy + 1));
    let leftSolid  = around.x;
    let rightSolid = around.y;
    let upSolid    = around.z;
    let downSolid  = around.w;
    let bEdge = -bounceEdge;
    // Reflect the velocity component heading into a solid neighbour.
    if (leftSolid  && vx < 0.0) { vx = vx * bEdge; }
    if (rightSolid && vx > 0.0) { vx = vx * bEdge; }
    if (upSolid    && vy < 0.0) { vy = vy * bEdge; }
    if (downSolid  && vy > 0.0) { vy = vy * bEdge; }
    // v26.64 CONFINEMENT GATE (the owner's rule: water only settles
    // where something confines it; full design + measured history in
    // docs/game/TUNING.md v26.64). A BED-CONTACT cell whose row can
    // reach open air seeds the calm field with the -1 open SENTINEL;
    // the cellState pass spreads it through connected water. Bed cells
    // only (surface raggedness self-sustained a marked fizz), and a
    // sentinel rather than a low value (ordinary lively calm must never
    // spread, or a sloshing basin chain-holds itself).
    var isOpenCell = false;
    if (sp.local.x > 0.0 && downSolid && rowOpen(c, cgx, cgy)) {
      isOpenCell = true;
      calmCellB[c] = -1.0;
    }
    // Surface friction — a floor brakes lateral motion, walls brake
    // vertical. This is the drag that kills the shoot-along-the-surface
    // jet pressure scatter creates on flat floors.
    if (downSolid) {
      var fricF = floorFric;
      // v25.45 — LEDGE LIP: a floor cell at an OPEN edge (a passable
      // horizontal neighbour with no floor under it) barely grips
      // (sp.feel.w), so a body pushed toward the lip SPILLS over instead
      // of damming into a fat blob hanging at the edge; only bead-scale
      // water (no push behind it) can rest there. Walled edges (stone-
      // lined ponds) are not lips — full friction. max() so a lip can
      // never grip harder than the floor. edit2 the CPU twin (070).
      let leftOpen  = !leftSolid  && !gridSolid(cgx - 1, cgy + 1);
      let rightOpen = !rightSolid && !gridSolid(cgx + 1, cgy + 1);
      if (leftOpen || rightOpen) { fricF = max(fricF, sp.feel.w); }
      // v26.64: an OPEN cell's whole contact line takes the lip-grade
      // slickness, not just the final edge cell. A draining sheet rides a
      // lubricated contact layer in reality; with full-strength floor
      // friction on the approach, a 1 percent wedge slope (about 6 px/s2
      // of drive) throttles the lip to a dribble and the wedge parks
      // (measured: 2028 particles to 1920 in 30 s).
      // The contagion mark (calm sentinel -1, spread by cellState) takes
      // the same slickness: the interior of a draining sheet is open in
      // every sense that matters even though its own 16-cell row walk
      // caps out inside the body.
      if (sp.local.x > 0.0 && (isOpenCell || calmCellB[c] < -0.5)) { fricF = max(fricF, sp.feel.w); }
      vx = vx * fricF;
    }
    // v26.64 SHALLOW-WATER DRIVE (design + measurements in TUNING.md
    // v26.64): under-resolved shallow columns have NO lateral
    // hydrostatic push in the grid (kill test: every damper off, wedge
    // still parked), so the force is modeled: a = 2g x surface slope
    // over the whole column. OPEN columns only (bed cell marked): a
    // settled pool's ragged packing slopes are statistically identical
    // to a drainable grade, and an ungated drive boiled confined basins
    // on their own noise. Gates: off above ~6-9 cells (real EOS takes
    // over) and below ~a monolayer (films never self-spread); overhangs
    // get nothing. v26.67 perf: the own-cell mark pre-gates the walks
    // (the climb marks a driven column within substeps; unmarked cell =
    // undriven column, so the 10-cell bed walk no longer runs for every
    // water cell just to decide "no").
    if (sp.local.x > 0.0 && (isOpenCell || calmCellB[c] < -0.5)) {
      var dBed = 99.0;
      var kD = 0u;
      loop {
        if (kD >= 10u) { break; }
        if (gridSolid(cgx, cgy + 1 + i32(kD))) { dBed = f32(kD); break; }
        let rowD = c + (kD + 1u) * gp.gridW;
        if (rowD >= gp.cells || f32(cellMass[rowD]) < 0.5 * FIXED_SCALE) { break; }
        kD = kD + 1u;
      }
      if (dBed < 10.0 && calmCellB[c + u32(dBed) * gp.gridW] < -0.5) {
        var hC = 0.0; var hL = 0.0; var hR = 0.0;
        let colW2 = c % gp.gridW;
        var kU = 0u;
        loop {
          if (kU >= 10u) { break; }
          let rowC = c - kU * gp.gridW;
          if (rowC >= gp.cells || i32(kU) > cgy - oy) { break; }
          hC = hC + f32(cellMass[rowC]);
          if (colW2 > 0u) { hL = hL + f32(cellMass[rowC - 1u]); }
          if (colW2 + 1u < gp.gridW) { hR = hR + f32(cellMass[rowC + 1u]); }
          kU = kU + 1u;
        }
        let toCells = ${LIQUID_INV_DENSITY} / FIXED_SCALE;
        hC = hC * toCells; hL = hL * toCells; hR = hR * toCells;
        if (leftSolid)  { hL = hC; }
        if (rightSolid) { hR = hC; }
        let hFull = hC + dBed;
        let sGate = 1.0 - smoothstep(6.0, 9.0, hFull);
        let fGate = smoothstep(0.55, 0.9, hFull);
        let slope = clamp((hL - hR) * 0.5, -0.8, 0.8);
        let gravB = sp.grav.x + (sp.grav.y - sp.grav.x) * oilK;
        // The 2x gain compensates the residual drags a real free
        // surface does not have (eddy exchange at the toe, turbulence
        // viscosity, partial reach on the rows above the bed): at the
        // physical 1x a 350 px wedge needed over two minutes to clear,
        // which still read as parked to the eye.
        vx = vx + 2.0 * gravB * slope * sGate * fGate *
             (gp.stepDt * gp.stepDt * gp.invCell);
      }
    }
    // v26.54: graded bottom boundary layer (sp.turb.z = FLOOR_REACH,
    // 0 = exact no-op). Floor friction above grips only the touching cell
    // row, so a shallow bore rode its own lubricated bottom layer: the
    // crest one to three cells up felt nothing and a single drip's surge
    // crossed a whole puddle. Real shallow water is stopped by exactly
    // this layer; it is why a puddle stills in about a second while a
    // lake sloshes on (in a film EVERY row is boundary layer, in a deep
    // body only the bottom skin is). Each non-floor cell probes down up
    // to three cells and the nearest floor below grips its lateral
    // motion by a height-decaying fraction of the floor friction.
    // Purely local, no depth classification, no speed gate; bulk water
    // four or more cells up is untouched.
    if (!downSolid && sp.turb.z > 0.0) {
      // Reach profile: measured on a 4-row film, a drip's surge crest
      // peaks 4-6 cells up and simply rode over a 3-cell reach, so the
      // grip extends 6 cells with a roughly exponential falloff. In a
      // one-tile pond (13 cells) this brakes the bottom half; in a lake
      // it is a thin skin.
      var reachW = 0.0;
      let below = cellSolid4(vec4<i32>(cgx), vec4<i32>(cgy) + vec4<i32>(2, 3, 4, 5));
      if (below.x) { reachW = 0.60; }
      else if (below.y) { reachW = 0.42; }
      else if (below.z) { reachW = 0.28; }
      else if (below.w) { reachW = 0.18; }
      else {
        let deeper = cellSolid4(vec4<i32>(cgx), vec4<i32>(cgy) + vec4<i32>(6, 7, 7, 7));
        if (deeper.x) { reachW = 0.11; }
        else if (deeper.y) { reachW = 0.06; }
      }
      if (reachW > 0.0) {
        // v26.63: a cell with DEEP WATER ABOVE it is a basin's bottom
        // skin, not a free-running sheet, and a basin's bottom boundary
        // layer drags at FULL strength no matter how lively the body is.
        // Real small pools die in seconds precisely because that layer is
        // most of their volume; ours coasted like a pendulum because the
        // lateral grip relaxed to its lively floor during the very slosh
        // it should have been draining (measured: a 170x44 basin seiche
        // plateaued at 7-12 px/s for 26 s and never calmed). A pour's
        // runout sheet has air a few cells up and keeps the lively-floor
        // slickness.
        var vxK = sp.turb.z;
        // v26.63: locally-calm cells take full lateral grip even while
        // the world's liveliness blend is relaxed (a distant pool's
        // agitation must not lubricate this one's floor).
        // v26.64: in local mode the LOCAL field owns the blend outright,
        // between the lively floor (sp.local.y) and the pushed full
        // strength. The old max() let the global rest push defeat the
        // confinement gate, parking a wedge on an open ledge (measured:
        // 2024 particles draining to only 1915 in 30 s).
        if (sp.local.x > 0.0) {
          // Shipped v26.63 base formula exactly (max() also guards the
          // sentinel; blending from cell calm alone let basins sustain
          // their own fizz, TUNING.md v26.64). The sentinel is a pure
          // CAP: open cells take at most sp.local.y reach.
          vxK = max(vxK, max(calmCellB[c], 0.0));
          if (isOpenCell || calmCellB[c] < -0.5) { vxK = min(vxK, sp.local.y); }
        }
        if (c >= gp.gridW * 7u) {
          let mUp4 = f32(cellMass[c - gp.gridW * 4u]);
          let mUp7 = f32(cellMass[c - gp.gridW * 7u]);
          if (mUp4 > 0.0 && mUp7 > 0.0) { vxK = 1.0; }
        }
        let blFric = 1.0 - (1.0 - floorFric) * reachW * vxK;
        vx = vx * blFric;
        // v26.55: the layer grips VERTICAL motion too (at 60 percent of
        // the lateral weight). The shallow-band fizz that survived every
        // velocity sink is a vertical pressure-gravity breathing orbit
        // (measured vy-dominant, 5-25 cell depths only); impermeability
        // of the bottom is the physical sink for it, exactly as the
        // lateral grip was for bores. Falls and pours only feel this in
        // their last few cells above a floor (a few ms of residence).
        // v26.61: the vertical grip takes its OWN strength floor
        // (sp.bathC.w) so it never relaxes with liveliness: the orbit is
        // vertical while a pour's runout (the reason the lateral grip
        // relaxes) is horizontal. Measured: a 1-3 row film at full grip
        // is stone dead even with the rest brake off, but fizzed at
        // 11-19 px/s forever at the 0.45 lively floor under the falls
        // scene's perpetual input.
        let vyK = max(sp.turb.z, sp.bathC.w);
        let blFricY = 1.0 - (1.0 - floorFric) * reachW * 0.6 * vyK;
        vy = vy * blFricY;
      }
    }
    if (leftSolid || rightSolid) { vy = vy * wallFric; }
  }
  cellVelX[c] = vx;
  cellVelY[c] = vy;
`;
  var WGSL_GRID_BOUNDARY =
    WGSL_GRID_BOUNDARY_HEAD + cellEntryDense(WGSL_GRID_BOUNDARY_BODY);

  /* ---- WGSL — G2P grid->particle gather (Stage 5) --------------------
   * The final kernel of the core MPM step. One thread per particle GATHERs
   * the resolved per-cell velocity (cellVelX/cellVelY, written by the
   * Stage-4 gridUpdate) over its 3x3 quadratic-B-spline stencil — no
   * atomics, every cell only read.
   *
   * G2P needs its own bind-group layout: the count-sort, P2G and Stage-4
   * layouts do not bind the right mix. G2P touches pos (rw — writes the
   * new position + velocity), affine (rw — writes the new APIC C matrix),
   * aux (rw — reads density, advances aeration), flag (rw — writes the
   * sleeping bit + restFrames) and cellVelX/cellVelY (read). 6 storage
   * buffers + the uniform — within the 8-buffer WebGPU floor.
   *
   * cellVelX/cellVelY are plain f32 here (the gridUpdate kernel wrote them
   * non-atomically, one thread per cell); the G2P kernel only reads them.
   * -------------------------------------------------------------------- */
  var WGSL_G2P_PRELUDE = /* wgsl */ `
struct P2GParams {
  count      : u32,
  gridW      : u32,
  gridH      : u32,
  originX    : u32,   // i32 bit pattern
  originY    : u32,   // i32 bit pattern
  cells      : u32,
  stepDt     : f32,
  invCell    : f32,
  worldCols  : f32,   // COLS      — world-bounds clamp
  worldTile  : f32,   // TILE      — world-bounds clamp
  worldRows  : f32,   // TOTAL_ROWS — world-bounds clamp
  _pad0      : f32,
  _pad1      : u32,
  _pad2      : u32,
  _pad3      : u32,
  _pad4      : u32,
  region     : vec4<f32>,   // v14.31 active-region box world px: minX,minY,maxX,maxY
};
@group(0) @binding(0) var<uniform> gp : P2GParams;
@group(0) @binding(1) var<storage, read_write> pos      : array<vec4<f32>>;
@group(0) @binding(2) var<storage, read_write> affine   : array<vec4<f32>>;
@group(0) @binding(3) var<storage, read_write> aux      : array<vec4<f32>>;
@group(0) @binding(4) var<storage, read_write> flag     : array<u32>;
@group(0) @binding(5) var<storage, read>       cellVelX : array<f32>;
@group(0) @binding(6) var<storage, read>       cellVelY : array<f32>;
// v25.56 BATH B1: the mass-normalized heat field (pressure layout wrote
// it this substep). Bound rw because the buffer is an atomic accumulator.
@group(0) @binding(8) var<storage, read_write> cellHeat : array<atomic<i32>>;
// v26.63: per-cell calm field, read by the rest brake in CALM_LOCAL mode.
@group(0) @binding(9) var<storage, read> calmCellG : array<f32>;

// Cell pitch (world px / cell) — LIQUID_CELL on the CPU side.
const CELL : f32 = ${LIQUID_CELL_DEFAULT};
const FIXED_SCALE : f32 = ${FIXED_SCALE};

// v14.26 — the fluid-feel constants liquidG2P reads (water motion scale,
// damping, aeration threshold/coeff) now flow live through the SimParams
// uniform sp (sp.g2pA / sp.g2pB); the binding is injected per-pipeline.
// LIQUID_INV_DENSITY is derived/structural and stays a baked const; the
// sleep / wake thresholds are perf-mitigation knobs (TUNING.md §2.8), not
// fluid feel, so they stay baked too.
const LIQUID_INV_DENSITY    : f32 = ${LIQUID_INV_DENSITY};
const LIQUID_SLEEP_FRAMES   : u32 = ${LIQUID_SLEEP_FRAMES}u;
const LIQUID_SLEEP_VSQ      : f32 = ${LIQUID_SLEEP_VSQ};
const LIQUID_WAKE_CELL_VSQ  : f32 = ${LIQUID_WAKE_CELL_VSQ};
const LIQUID_REST_BRAKE_VSQ : f32 = ${LIQUID_REST_BRAKE_VSQ};
const LIQUID_REST_BRAKE     : f32 = ${LIQUID_REST_BRAKE};
const LIQUID_REST_BRAKE_HARD_VSQ : f32 = ${LIQUID_REST_BRAKE_HARD_VSQ};
const LIQUID_REST_BRAKE_HARD     : f32 = ${LIQUID_REST_BRAKE_HARD};

// v14.31 — active-region cull. A particle outside gp.region is settled
// off-screen water; the sim skips it (the smaller grid does not enclose
// its cell). Must be tested before any cell-index math.
fn outOfRegion(p : vec2<f32>) -> bool {
  return p.x < gp.region.x || p.x > gp.region.z
      || p.y < gp.region.y || p.y > gp.region.w;
}
`;

  /* g2pGather — one thread per particle. A faithful port of the CPU
   * liquidG2P:
   *   - frozen particles are skipped (the CPU `continue`).
   *   - sleeping particles scan the 9 stencil cells' resolved velocity;
   *     if the max cell kinetic energy stays below LIQUID_WAKE_CELL_VSQ
   *     the particle is left untouched (stays asleep), else the sleeping
   *     bit clears + restFrames resets and the particle proceeds.
   *   - awake particles recompute the 3x3 quadratic-B-spline stencil from
   *     pos (pos has not moved — G2P runs before it writes the new pos),
   *     gather velocity from the 9 cellVelX/cellVelY cells with the
   *     unrolled gv00..gv11 affine accumulation, then reconstruct the
   *     APIC C matrix as gv00 = 4*(gv00 + vx*ddx) etc.
   *   - water (type 0) scales gathered velocity + C by LIQUID_WATER_-
   *     MOTION_SCALE.
   *   - the new grid-unit position is clamped to world bounds, the damped
   *     velocity (cell -> world px/s) is written, aeration is advanced
   *     from the per-step acceleration magnitude, and the sleep tracking
   *     (restFrames vs LIQUID_SLEEP_FRAMES / LIQUID_SLEEP_VSQ) writes the
   *     sleeping bit + restFrames back into flag.
   *   - Stage 6 — the pre-step world position is stashed into aux.zw
   *     before pos is overwritten; the collide kernel (chained straight
   *     after) reads it as the terrain-collision rollback target.
   * The 1-cell grid margin keeps the whole 3x3 in [0, cells) so the dense
   * cell index needs no clamp.
   * Terrain collision (liquidMoveParticle) is NOT part of G2P — it is the
   * separate collide kernel, chained after this one (Stage 6). */
  var WGSL_G2P_GATHER = /* wgsl */ `
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid : vec3<u32>) {
  let i = gid.x;
  if (i >= gp.count) { return; }
  let fl = flag[i];
  if (((fl & 3u) | ((fl >> 4u) & 4u)) == 5u) { return; } // independent grain contacts
  // flag bitpack: type[0:1,6] origin[2:3] sleeping[4] frozen[5] rest[8:23].
  let frozen   = (fl >> 5u) & 1u;
  if (frozen != 0u) { return; }
  if (outOfRegion(pos[i].xy)) { return; }   // v14.31 - skip off-region

  let ox = bitcast<i32>(gp.originX);
  let oy = bitcast<i32>(gp.originY);

  // Stencil from the pre-step position (P2G's lx/dx, recomputed —
  // bit-identical since the particle has not moved between P2G and G2P).
  let pp  = pos[i];
  let lx  = pp.x * gp.invCell;
  let ly  = pp.y * gp.invCell;
  let gx  = i32(floor(lx));
  let gy  = i32(floor(ly));
  let ddx = f32(gx) + 0.5 - lx;
  let ddy = f32(gy) + 0.5 - ly;

  let wx0 = (ddx + 0.5) * (ddx + 0.5) * 0.5;
  let wx1 = 0.75 - ddx * ddx;
  let wx2 = (ddx - 0.5) * (ddx - 0.5) * 0.5;
  let wy0 = (ddy + 0.5) * (ddy + 0.5) * 0.5;
  let wy1 = 0.75 - ddy * ddy;
  let wy2 = (ddy - 0.5) * (ddy - 0.5) * 0.5;

  // Dense base cell; the 1-cell margin keeps the full 3x3 in range.
  let bx = gx - ox;
  let by = gy - oy;
  let row0 = (by - 1) * i32(gp.gridW) + bx;
  let row1 =  by      * i32(gp.gridW) + bx;
  let row2 = (by + 1) * i32(gp.gridW) + bx;
  var nbr : array<u32, 9>;
  nbr[0] = u32(row0 - 1); nbr[1] = u32(row0); nbr[2] = u32(row0 + 1);
  nbr[3] = u32(row1 - 1); nbr[4] = u32(row1); nbr[5] = u32(row1 + 1);
  nbr[6] = u32(row2 - 1); nbr[7] = u32(row2); nbr[8] = u32(row2 + 1);
  var wgt : array<f32, 9>;
  wgt[0] = wx0 * wy0; wgt[1] = wx1 * wy0; wgt[2] = wx2 * wy0;
  wgt[3] = wx0 * wy1; wgt[4] = wx1 * wy1; wgt[5] = wx2 * wy1;
  wgt[6] = wx0 * wy2; wgt[7] = wx1 * wy2; wgt[8] = wx2 * wy2;

  // --- Sleeping particles: scan the 9 stencil cells' resolved velocity.
  // Any cell whose kinetic energy clears the wake threshold re-wakes the
  // particle (a disturbance directly under it must wake it too, not just
  // one at its centre cell). If nothing is loud enough, leave it asleep.
  // restBase carries the pre-step restFrames into the sleep tracking; a
  // woken particle resets it to 0 (the CPU sets liquidRestFrames=0 on wake).
  var restBase : u32 = (fl >> 8u) & 0xffffu;
  let sleeping = (fl >> 4u) & 1u;
  // v24.120 debug kit — coll.w carries the live debug bitmask (bit 1 =
  // no-sleep, bit 2 = no-brake); see LIQUID_DBG_FLAGS / writeSimParams.
  let dbgF = u32(sp.coll.w + 0.5);
  if (sleeping != 0u) {
    if ((dbgF & 1u) != 0u) {
      // No-sleep — force-wake; skip the scan. The flag rebuild at the
      // bottom clears the sleep bit (this branch never re-sets it).
      restBase = 0u;
    } else if (abs(bathThermalSample(pp.xy, (fl & 3u) | ((fl >> 4u) & 4u)).x) > 0.25 || (sp.bathA.w > 0.5 && ((fl >> 24u) & 0xffu) > 20u)) {
      // v25.92 BANYA: HOT water never stays asleep. A sleeping parcel
      // skips the rest of G2P, where buoyancy lives, so heated water froze
      // into a painted blanket (hot but paralyzed). Bath-gated: with the
      // bath off the heat bits are 0 and this branch never takes.
      restBase = 0u;
    } else {
      var wakeMax : f32 = 0.0;
      for (var s : u32 = 0u; s < 9u; s = s + 1u) {
        let wc  = nbr[s];
        let wvx = cellVelX[wc];
        let wvy = cellVelY[wc];
        let wmag = wvx * wvx + wvy * wvy;
        if (wmag > wakeMax) { wakeMax = wmag; }
      }
      // v24.150 — while the body is LIVELY (calm < 0.5, g2pB.w) the wake
      // bar drops ~8x so long low-amplitude swells recruit sleepers and a
      // big wave can cross the whole lake (saharan's tank: nothing sleeps,
      // everything participates). Settled keeps the strict v24.125 bar.
      // Branch (not mix) so calm=1 is byte-identical for the self-tests.
      var wakeBar = LIQUID_WAKE_CELL_VSQ;
      if (sp.g2pB.w < 0.5) { wakeBar = LIQUID_WAKE_CELL_VSQ * 0.12; }
      if (wakeMax < wakeBar) { return; }   // stays asleep
      // Woken — the rest of the gather runs for it this frame; restFrames
      // starts from 0 (the CPU resets liquidRestFrames to 0 on wake).
      restBase = 0u;
    }
  }

  // --- Awake gather — unrolled 9-corner velocity + affine accumulation.
  // Mirrors the CPU's hardcoded stencil ox/oy folds (centre column/row
  // contribute no gradient term).
  var vx   : f32 = 0.0;
  var vy   : f32 = 0.0;
  var gv00 : f32 = 0.0;
  var gv01 : f32 = 0.0;
  var gv10 : f32 = 0.0;
  var gv11 : f32 = 0.0;
  var wi : f32; var vxi : f32; var vyi : f32; var wvxi : f32; var wvyi : f32;
  // s=0  ox=-1 oy=-1
  wi = wgt[0]; vxi = cellVelX[nbr[0]]; vyi = cellVelY[nbr[0]];
  wvxi = wi * vxi; wvyi = wi * vyi; vx = vx + wvxi; vy = vy + wvyi;
  gv00 = gv00 - wvxi; gv01 = gv01 - wvxi; gv10 = gv10 - wvyi; gv11 = gv11 - wvyi;
  // s=1  ox=0  oy=-1
  wi = wgt[1]; vxi = cellVelX[nbr[1]]; vyi = cellVelY[nbr[1]];
  wvxi = wi * vxi; wvyi = wi * vyi; vx = vx + wvxi; vy = vy + wvyi;
  gv01 = gv01 - wvxi; gv11 = gv11 - wvyi;
  // s=2  ox=+1 oy=-1
  wi = wgt[2]; vxi = cellVelX[nbr[2]]; vyi = cellVelY[nbr[2]];
  wvxi = wi * vxi; wvyi = wi * vyi; vx = vx + wvxi; vy = vy + wvyi;
  gv00 = gv00 + wvxi; gv01 = gv01 - wvxi; gv10 = gv10 + wvyi; gv11 = gv11 - wvyi;
  // s=3  ox=-1 oy=0
  wi = wgt[3]; vxi = cellVelX[nbr[3]]; vyi = cellVelY[nbr[3]];
  wvxi = wi * vxi; wvyi = wi * vyi; vx = vx + wvxi; vy = vy + wvyi;
  gv00 = gv00 - wvxi; gv10 = gv10 - wvyi;
  // s=4  ox=0  oy=0  (centre, no gradient contribution)
  wi = wgt[4]; vxi = cellVelX[nbr[4]]; vyi = cellVelY[nbr[4]];
  vx = vx + wi * vxi; vy = vy + wi * vyi;
  // s=5  ox=+1 oy=0
  wi = wgt[5]; vxi = cellVelX[nbr[5]]; vyi = cellVelY[nbr[5]];
  wvxi = wi * vxi; wvyi = wi * vyi; vx = vx + wvxi; vy = vy + wvyi;
  gv00 = gv00 + wvxi; gv10 = gv10 + wvyi;
  // s=6  ox=-1 oy=+1
  wi = wgt[6]; vxi = cellVelX[nbr[6]]; vyi = cellVelY[nbr[6]];
  wvxi = wi * vxi; wvyi = wi * vyi; vx = vx + wvxi; vy = vy + wvyi;
  gv00 = gv00 - wvxi; gv01 = gv01 + wvxi; gv10 = gv10 - wvyi; gv11 = gv11 + wvyi;
  // s=7  ox=0  oy=+1
  wi = wgt[7]; vxi = cellVelX[nbr[7]]; vyi = cellVelY[nbr[7]];
  wvxi = wi * vxi; wvyi = wi * vyi; vx = vx + wvxi; vy = vy + wvyi;
  gv01 = gv01 + wvxi; gv11 = gv11 + wvyi;
  // s=8  ox=+1 oy=+1
  wi = wgt[8]; vxi = cellVelX[nbr[8]]; vyi = cellVelY[nbr[8]];
  wvxi = wi * vxi; wvyi = wi * vyi; vx = vx + wvxi; vy = vy + wvyi;
  gv00 = gv00 + wvxi; gv01 = gv01 + wvxi; gv10 = gv10 + wvyi; gv11 = gv11 + wvyi;

  // v25.56 BATH B1: gather the mass-normalized cell heat with the same
  // stencil, relax the particle's heat toward it (diffusion), take the
  // source rect, and cool toward ambient. tHeat stays 0 unless the bath
  // is on, and every term below multiplies by it: byte-identical when off.
  var tHeat : f32 = 0.0;
  if (sp.bathA.w > 0.5) {
    var hAcc : f32 = 0.0;
    for (var s : u32 = 0u; s < 9u; s = s + 1u) {
      hAcc = hAcc + wgt[s] * (f32(atomicLoad(&cellHeat[nbr[s]])) / FIXED_SCALE);
    }
    tHeat = f32((fl >> 24u) & 0xffu) / 127.5;
    tHeat = tHeat + (hAcc / 127.5 - tHeat) * sp.bathA.x;
    if (pp.x >= sp.bathB.x && pp.x <= sp.bathB.z &&
        pp.y >= sp.bathB.y && pp.y <= sp.bathB.w) {
      tHeat = tHeat + (sp.bathC.x - tHeat) * sp.bathC.y;
    }
    tHeat = tHeat * max(0.0, 1.0 - sp.bathA.y * gp.stepDt);
    tHeat = clamp(tHeat, 0.0, 2.0);
  }

  let thermal = bathThermalSample(pp.xy, (fl & 3u) | ((fl >> 4u) & 4u));
  if (sp.thermalMeta.x > 0.5) { tHeat = thermal.y; }

  // Reconstruct the APIC affine matrix C (== the CPU's 4*(gv + v*dd)).
  gv00 = 4.0 * (gv00 + vx * ddx);
  gv01 = 4.0 * (gv01 + vx * ddy);
  gv10 = 4.0 * (gv10 + vy * ddx);
  gv11 = 4.0 * (gv11 + vy * ddy);

  let oil = ((fl & 3u) | ((fl >> 4u) & 4u)) == 1u;
  if (!oil) {
    // v14.26 — water motion scale is live in the SimParams uniform.
    let motion = sp.g2pA.x;
    vx = vx * motion;
    vy = vy * motion;
    gv00 = gv00 * motion;
    gv01 = gv01 * motion;
    gv10 = gv10 * motion;
    gv11 = gv11 * motion;
  }

  // Mineral liquids share the pressure field with water. Only their carried
  // shear and lateral spray are damped; there is no standing body-force that
  // can restart a calm basin. Keep the CPU/reference twins in lockstep.
  let material = ((fl & 3u) | ((fl >> 4u) & 4u));
  if (material >= 2u) {
    var shearRate = 0.9;
    var lateralRate = 0.35;
    if (material == 3u) { shearRate = 16.0; lateralRate = 3.0; }
    if (material == 4u) { shearRate = 8.0; lateralRate = 1.5; }
    if (material == 5u) { shearRate = f32(${LIQUID_SNOW_SHEAR}); lateralRate = f32(${LIQUID_SNOW_DRAG}); }
    let shearKeep = 1.0 / (1.0 + shearRate * gp.stepDt);
    let lateralKeep = 1.0 / (1.0 + lateralRate * gp.stepDt);
    vx = vx * lateralKeep;
    if (material == 5u && vy < 0.0) { vy = vy * lateralKeep; }
    gv00 = gv00 * shearKeep; gv01 = gv01 * shearKeep;
    gv10 = gv10 * shearKeep; gv11 = gv11 * shearKeep;
  }

  if (material == 5u) {
    let support = clamp((aux[i].x - 0.3) / 0.55, 0.0, 1.0);
    let slip = f32(${LIQUID_SNOW_FRICTION}) * gp.stepDt * gp.stepDt * gp.invCell * support;
    vx = sign(vx) * max(0.0, abs(vx) - slip);
    if (vy < 0.0) { vy = min(0.0, vy + slip); }
  }

  // v26.13 — CFL/transport invariant. vx/vy are grid-cell displacement
  // for THIS substep, so cap them before they are added to position. The
  // old MAX_VEL block ran only after npx/npy were committed; it limited
  // the velocity stored for the next step but allowed the current step to
  // teleport arbitrarily far. Scale the affine term with the same factor
  // when the gathered field is clipped so APIC cannot re-inject the
  // discarded extreme gradient on the next P2G pass.
  if (!oil && sp.g2pC.x > 0.0) {
    let maxDisp = sp.g2pC.x * gp.stepDt * gp.invCell;
    let move2 = vx * vx + vy * vy;
    if (move2 > maxDisp * maxDisp) {
      let moveSc = maxDisp / sqrt(move2);
      vx = vx * moveSc;
      vy = vy * moveSc;
      gv00 = gv00 * moveSc;
      gv01 = gv01 * moveSc;
      gv10 = gv10 * moveSc;
      gv11 = gv11 * moveSc;
    }
  }

  // World-bounds clamp on the new grid-unit position (CPU minX/maxX/minY/
  // maxY). vx/vy are then re-derived as the clamped displacement.
  let minX = 1.0 + 1e-3;
  let maxX = gp.worldCols * gp.worldTile / CELL - minX;
  let minY = -400.0 * gp.worldTile / CELL;
  let maxY = (gp.worldRows + 1.0) * gp.worldTile / CELL;
  let npx = max(minX, min(maxX, lx + vx));
  let npy = max(minY, min(maxY, ly + vy));
  vx = npx - lx;
  vy = npy - ly;

  // Aeration — bleed in from the per-step acceleration magnitude. The
  // pre-step velocity is liquidPVX/PVY == pos.zw * stepDt * invCell.
  let pvx = pp.z * gp.stepDt * gp.invCell;
  let pvy = pp.w * gp.stepDt * gp.invCell;
  let ax = vx - pvx;
  let ay = vy - pvy;
  let alen = sqrt(ax * ax + ay * ay);
  let densityRatio = aux[i].x * LIQUID_INV_DENSITY;
  // v14.26 — aeration threshold/coeff live in the SimParams uniform.
  let aerThreshold = select(sp.g2pA.w, sp.g2pB.x, oil);
  let aerCoeff     = select(sp.g2pB.y, sp.g2pB.z, oil);
  var newAer : f32 = aux[i].y;
  if (densityRatio < aerThreshold) {
    newAer = min(1.0, newAer + alen * (1.0 - densityRatio / aerThreshold) * aerCoeff);
  }
  // Breaking crests carry their foam away in the existing aeration field.
  // The shear rate ignores rigid translation and rotation. See liquidG2P.
  if (sp.bathC.z > 0. && material == 0u && densityRatio < .96 && pp.y < sp.bathC.z + 64.) {
    let shear = abs(gv01 + gv10) / gp.stepDt;
    let churn = smoothstep(4.,15.,shear) * (1. - smoothstep(.55,.96,densityRatio));
    newAer += (1.-newAer) * min(1.,10. * churn * gp.stepDt);
  }

  // Write back: new position (cell -> world px), damped velocity
  // (cell -> world px/s), the APIC C matrix, the advanced aeration.
  // Stage 6 — stash the pre-step world position into aux.zw BEFORE pos is
  // overwritten: the collide kernel (which runs after g2p) needs it as the
  // rollback target, the CPU liquidMoveParticle's liquidPrevX/PrevY (set
  // in liquidP2G to the position at the start of the step). aux.zw is
  // written only for particles that reach here — frozen/still-asleep
  // particles returned early, and collide skips exactly that same set.
  aux[i].z = pp.x;
  aux[i].w = pp.y;
  let invStep = 1.0 / gp.stepDt;
  // v14.26 — per-step velocity damping is live in the SimParams uniform.
  let damp  = select(sp.g2pA.y, sp.g2pA.z, oil);
  var newVX = vx * CELL * invStep * damp;
  var newVY = vy * CELL * invStep * damp;
  // v24.112 rest brake — extra low-speed damping so the standing pressure
  // noise floor decays to true rest and the sleep gate can latch; real
  // flows above the threshold are untouched. Two stages: gentle under
  // 25 px/s, hard under 10 px/s (the pressure-cycle pump otherwise
  // sustains a ~12 px/s shimmer forever).
  let vBrk = newVX * newVX + newVY * newVY;
  // Granular yielding settles snow without braking its airborne apex.
  if (material != 5u && (dbgF & 2u) == 0u && vBrk < LIQUID_REST_BRAKE_VSQ) {
    var bf = LIQUID_REST_BRAKE;
    if (vBrk < LIQUID_REST_BRAKE_HARD_VSQ) { bf = LIQUID_REST_BRAKE_HARD; }
    // v24.145 — the brake is a REST device: scale toward 1 by the calm
    // ramp (g2pB.w; 0 = stimulated, 1 = settling), so active water flows
    // undamped. At calm=1 this is exactly bf (Sterbenz: 1+(bf-1) is
    // lossless in f32), so the self-tests are byte-identical.
    // v26.63: in CALM_LOCAL mode g2pB.w is a pure strength scale and the
    // locality comes from THIS particle's cell in the calm field, so a
    // distant pool's agitation cannot release the brake here. Legacy
    // path (local 0) is expression-identical.
    var calmEff = sp.g2pB.w;
    // max() guards the v26.64 open sentinel (-1): an open-marked cell
    // takes zero brake, and the sentinel must never flip the sign.
    if (sp.local.x > 0.0) { calmEff = calmEff * max(calmCellG[nbr[4]], 0.0); }
    let bfC = 1.0 + (bf - 1.0) * calmEff;
    newVX = newVX * bfC;
    newVY = newVY * bfC;
  }
  // v26.53 — smooth LOW-SPEED tail brake for supported body water. The
  // neighbour filter above cannot shorten coherent slosh by design, which
  // made the standalone slider's endpoints look identical. This second stage
  // removes a tunable amount of shared low-speed momentum, but only after the
  // water is below the quiet speed gate. Density support fades the brake out
  // below 0.55 and removes it entirely by 0.30, so separate spray keeps its
  // complete arc. sp.quiet.w is a per-substep strength; zero is an exact no-op.
  if (!oil && sp.quiet.w > 0.0) {
    let quietSpeed = sqrt(newVX * newVX + newVY * newVY);
    let quietTail = 1.0 - smoothstep(sp.quiet.y * 0.25, sp.quiet.y, quietSpeed);
    let quietBody = smoothstep(0.30, 0.55, densityRatio);
    // v26.64: the open sentinel releases the tail entirely (full tail
    // pinned a draining wedge at terminal creep); POSITIVE calm must
    // NOT scale it (halved the orbit kill in basins, TUNING.md).
    var quietW = sp.quiet.w;
    if (sp.local.x > 0.0 && calmCellG[nbr[4]] < -0.5) { quietW = 0.0; }
    let quietKeep = 1.0 - clamp(quietW * quietTail * quietBody, 0.0, 0.2);
    newVX = newVX * quietKeep;
    newVY = newVY * quietKeep;
  }
  // v24.173 Old-Faithful — speed-gated burst damp + hard velocity clamp
  // (water only). Bleed energy from FAST water so a stir settles while
  // resting water (below the gate) is untouched, then cap the speed so an
  // over-compressed ejection cannot run away into the "explosion fest".
  // Carried linear velocity only (move + affine stay full = MLS-MPM-
  // consistent). vBrk is the pre-brake speed^2; the burst gate sits above
  // the rest-brake band so the two never overlap. g2pC = (maxVel, burstDamp,
  // gateLo, gateHi). edit2 the CPU fallback (sluice 070) + the fr() reference.
  if (!oil) {
    let burstDamp = sp.g2pC.y;
    if (burstDamp < 1.0) {
      let gLo = sp.g2pC.z * sp.g2pC.z;
      if (vBrk > gLo) {
        let gHi = sp.g2pC.w * sp.g2pC.w;
        var bT = (vBrk - gLo) / (gHi - gLo);
        if (bT > 1.0) { bT = 1.0; }
        let bF = 1.0 + (burstDamp - 1.0) * bT;
        newVX = newVX * bF;
        newVY = newVY * bF;
      }
    }
    let maxVel = sp.g2pC.x;
    if (maxVel > 0.0) {
      let spd2 = newVX * newVX + newVY * newVY;
      let mv2 = maxVel * maxVel;
      if (spd2 > mv2) {
        let sc = maxVel / sqrt(spd2);
        newVX = newVX * sc;
        newVY = newVY * sc;
      }
    }
    // v25.41 — AIR DRAG: a separated droplet decelerates in air instead of
    // flying ballistic (the sim had zero air resistance). densityRatio
    // < 0.55 means the particle has left the body (surface skin reads
    // 0.5-0.9, airborne spray 0.1-0.3); drag ramps to full by 0.35.
    // sp.feel.y = per-substep keep factor; 1 = off (exact old path).
    // edit2 the CPU fallback (sluice 070) + the fr() reference.
    let airDrag = sp.feel.y;
    if (airDrag < 1.0 && densityRatio < 0.55) {
      var adT = (0.55 - densityRatio) * 5.0;
      if (adT > 1.0) { adT = 1.0; }
      let adF = 1.0 + (airDrag - 1.0) * adT;
      newVX = newVX * adF;
      newVY = newVY * adF;
    }
  }
  // v25.56 BATH B1: thermal buoyancy (water only). Upward is negative y;
  // it scales with heat above ambient, so ambient water is untouched.
  // v25.96: capped BELOW gravity (600). Buoyancy is a body force here, so
  // an uncapped lift let hot parcels outrun free fall and stand as a
  // permanent fountain above the surface. Under the cap, hot water rises
  // only relative to cooler water and always falls back through air.
  if (!oil) {
    newVY = newVY - min(sp.bathA.z * tHeat, 450.0) * gp.stepDt;
  }
  newVY = newVY - thermal.x * gp.stepDt;
  pos[i] = vec4<f32>(npx * CELL, npy * CELL, newVX, newVY);
  affine[i] = vec4<f32>(gv00, gv01, gv10, gv11);
  aux[i].y = newAer;

  // Sleep tracking — a particle that has barely moved for many frames is
  // marked sleeping so future substeps skip pressure + G2P for it.
  // restBase is the pre-step restFrames (0 if the particle was just woken).
  var rest : u32 = restBase;
  var sleepBit : u32 = 0u;
  // v24.150 — latch only while SETTLING (calm >= 0.5): lively water never
  // freezes mid-wave, so swells keep their whole body. Settled behaviour
  // is byte-identical (calm = 1).
  // v25.92 BANYA: a hot particle refuses the sleep latch too, or it dozes
  // off between convection pulses and the cell dies. Zero-effect when off.
  let bathHot = abs(thermal.x) > 0.25 || (sp.bathA.w > 0.5 && tHeat > 0.16);
  if ((dbgF & 1u) == 0u && !bathHot && sp.g2pB.w >= 0.5 && newVX * newVX + newVY * newVY < LIQUID_SLEEP_VSQ) {
    rest = rest + 1u;
    if (rest > LIQUID_SLEEP_FRAMES) {
      sleepBit = 1u;
      rest = LIQUID_SLEEP_FRAMES;
      // v24.112 — drop any residual foam at the sleep transition. A
      // sleeping particle skips the passes that decay aeration, so leftover
      // foam would otherwise freeze on the surface as permanent speckles.
      aux[i].y = 0.0;
    }
  } else {
    rest = 0u;
  }
  // Rebuild the flag: keep type[0:1,6]+origin[2:3], set sleeping[4],
  // clear frozen[5] (a frozen particle never reaches here), set rest[8:23].
  // v25.56 BATH B1: bits 24:31 carry the particle heat, floor-encoded so
  // cooling always reaches true 0 (and 0 when the bath is off = old bits).
  let tBits = u32(clamp(floor(tHeat * 127.5), 0.0, 255.0));
  flag[i] = (fl & 0x4fu) | (sleepBit << 4u) | (rest << 8u) | (tBits << 24u);
}
`;

  /* ---- WGSL — terrain collision (Stage 6) ----------------------------
   * The collide kernel ports the CPU liquidMoveParticle. It runs as the
   * final kernel of the per-frame chain (... -> g2p -> collide), one
   * thread per particle, after g2p has written the new position.
   *
   * It needs its own bind-group layout: pos (rw — reads + writes the new
   * position/velocity), aux (rw — reads the g2p-stashed pre-step position
   * from .zw as the rollback target, may bump aeration .y), flag (read —
   * type for the bounce factor, frozen/sleeping to skip) and terrainMask
   * (read — the uploaded 1-bit-per-tile solidity mask). 3 storage buffers
   * + the uniform, within the 8-buffer WebGPU floor.
   *
   * Faithful port of liquidMoveParticle:
   *   - skip frozen OR sleeping (the CPU move loop's `continue` — those
   *     particles never call liquidMoveParticle).
   *   - probe solidity at 4 points (x,y+/-r) and (x+/-r,y); on a hit roll
   *     back to the pre-step position, reflect velocity by -bounce, bump
   *     aeration, and if still solid try up to 8 nudge offsets.
   *   - clamp to world bounds (x to [r, COLS*TILE-r]; y only on the lower
   *     edge — y > (TOTAL_ROWS+2)*TILE — there is NO upper clamp, the moon
   *     lives at negative rows).
   * The miner-silhouette half of the CPU liquidSolidAt is NOT ported —
   * Stage 6 is terrain-only; the dynamic miner collision is a Stage-8
   * game-bridge concern. // TODO Stage 8
   * -------------------------------------------------------------------- */
  var WGSL_COLLIDE_PRELUDE = /* wgsl */ `
struct P2GParams {
  count      : u32,
  gridW      : u32,
  gridH      : u32,
  originX    : u32,   // i32 bit pattern
  originY    : u32,   // i32 bit pattern
  cells      : u32,
  stepDt     : f32,
  invCell    : f32,
  worldCols  : f32,   // COLS       — world-bounds clamp
  worldTile  : f32,   // TILE       — world-bounds clamp / tile lookup
  worldRows  : f32,   // TOTAL_ROWS — world-bounds clamp
  boreWords      : u32,
  tileOrigC  : u32,   // i32 bit pattern — terrain rect origin column
  tileOrigR  : u32,   // i32 bit pattern — terrain rect origin row
  tileW      : u32,   // terrain rect width  in tiles
  tileH      : u32,   // terrain rect height in tiles
  region     : vec4<f32>,   // v14.31 active-region box world px: minX,minY,maxX,maxY
};
@group(0) @binding(0) var<uniform> gp : P2GParams;
@group(0) @binding(1) var<storage, read_write> pos         : array<vec4<f32>>;
@group(0) @binding(2) var<storage, read_write> aux         : array<vec4<f32>>;
@group(0) @binding(3) var<storage, read_write> flag        : array<u32>;
@group(0) @binding(4) var<storage, read>       terrainMask : array<u32>;
// Stage 8 — the GameParams uniform (binding 5) carries the player pose so
// the collide ring can also test the moving miner silhouette.
@group(0) @binding(5) var<uniform> gameP : GameParams;

// Collision tunables. COLLIDE_RADIUS is derived (CELL * 0.5 * 0.85),
// structural — stays a baked const. v14.26 — the per-fluid terrain
// restitution (BOUNCE_WATER / BOUNCE_OIL) is now live in the SimParams
// uniform sp (sp.coll.xy); the struct + binding are appended per-pipeline.
const COLLIDE_RADIUS : f32 = ${LIQUID_COLLIDE_RADIUS};

// v14.31 — active-region cull. A particle outside gp.region is settled
// off-screen water; the sim skips it (the smaller grid does not enclose
// its cell). Must be tested before any cell-index math.
fn outOfRegion(p : vec2<f32>) -> bool {
  return p.x < gp.region.x || p.x > gp.region.z
      || p.y < gp.region.y || p.y > gp.region.w;
}
`;

  /* collideMove — the per-particle terrain-collision kernel. One thread
   * per particle; a faithful port of the CPU liquidMoveParticle (terrain-
   * only — see the WGSL_COLLIDE_PRELUDE banner). */
  var WGSL_COLLIDE = /* wgsl */ `
// Sample the uploaded terrain bitmask at a world-px point. The mask is
// 1 bit/tile, row-major over the [tileOrigC..+tileW) x [tileOrigR..+tileH)
// tile rect. A point in a tile outside that rect reads non-solid — the
// rect is the particle bbox + a 1-tile halo, so a world-bounds-clamped
// particle's +/-r probes always land inside; this just keeps a stray
// index safe (== the CPU clamp behaviour for out-of-region probes).
fn terrainSolidAt(px : f32, py : f32) -> bool {
  if (bowlSolid(px,py)) { return true; }
  let oc = bitcast<i32>(gp.tileOrigC);
  let orow = bitcast<i32>(gp.tileOrigR);
  let tc = i32(floor(px / gp.worldTile)) - oc;
  let tr = i32(floor(py / gp.worldTile)) - orow;
  if (tc < 0 || tr < 0 || tc >= i32(gp.tileW) || tr >= i32(gp.tileH)) {
    return false;
  }
  let idx = u32(tr) * gp.tileW + u32(tc);
  let word = terrainMask[idx >> 5u];
  return ((word >> (idx & 31u)) & 1u) != 0u && !boreOpen(idx, vec2f(px,py));
}
${terrainBoreWGSL('gp', 'terrainMask')}

// Twin of liquidLedgeSlide in 070. Move along the clear top face, never
// through a tile. Both upper quadrants must be air and only one lower solid.
fn ledgeSlide(p:vec2f, r:f32, dt:f32) -> f32 {
  let inset = sp.local.z;
  if (inset <= 0.) { return 0.; }
  let top = ceil(p.y / gp.worldTile) * gp.worldTile;
  if (top - p.y > r + 0.75) { return 0.; }
  let lip = round(p.x / gp.worldTile) * gp.worldTile;
  if (abs(p.x-lip) > inset || lip <= 0. || lip >= gp.worldCols * gp.worldTile) { return 0.; }
  let left = terrainSolidAt(lip-1., top+1.);
  let right = terrainSolidAt(lip+1., top+1.);
  if (left == right || terrainSolidAt(lip-1., top-1.) || terrainSolidAt(lip+1., top-1.)) { return 0.; }
  let dir = select(-1., 1., left);
  let depth = (lip-p.x)*dir;
  if (depth < -r) { return 0.; }
  let slope = 1. - max(0., depth) / inset;
  return dir * min(r * 0.5, dt * (6. + 18. * slope));
}

// Moving-miner contacts use the uploaded curved cab and flat track outline.
// CPU twin: rigHullQuery / liquidProjectMiner in 069 and 070.
fn minerExitClear(p : vec2<f32>, q : vec2<f32>, r : f32) -> bool {
  let steps = max(1.0, ceil(length(q - p) / max(1.0, r)));
  for (var s : f32 = 1.0; s <= steps; s = s + 1.0) {
    let v = mix(p, q, s / steps);
    if (terrainSolidAt(v.x - r, v.y) || terrainSolidAt(v.x + r, v.y) ||
        terrainSolidAt(v.x, v.y - r) || terrainSolidAt(v.x, v.y + r)) { return false; }
  }
  return true;
}
fn projectMiner(p : vec2<f32>, vel : vec2<f32>, radius : f32, grain : bool) -> vec4<f32> {
  if (!minerContains(p, radius)) { return vec4<f32>(p, vel); }
  let nearest = minerContact(p);
  let pv = minerMotion(nearest.point) * select(gameP.motion.w, 1., grain);
  let vlen = length(pv);
  var best : f32 = 1e9;
  var result = vec4<f32>(p, vel);
  let pad = radius + 0.22;
  let count = i32(gameP.rigMeta.x);
  for (var face : i32 = -1; face < count; face = face + 1) {
    var q = nearest.point + nearest.normal * pad;
    var n = nearest.normal;
    if (face >= 0) {
      let a = gameP.rigPts[face];
      let edge = gameP.rigPts[(face + 1) % count].xy - a.xy;
      let t = clamp(dot(p - a.xy, edge) / dot(edge, edge), 0.0, 1.0);
      n = a.zw;
      q = a.xy + edge * t + n * pad;
    }
    if (minerContains(q, radius)) { continue; }
    var score = length(q - p);
    if (vlen > 0.5) { score = score - dot(q - p, pv) / vlen * 0.45; }
    if (score >= best || !minerExitClear(p, q, radius)) { continue; }
    best = score;
    result = vec4<f32>(q, n);
    if(face<0 && nearest.distance>=0.){break;}
  }
  if(best==1e9){return vec4f(p,vel);}
  let normal=result.zw;
  let tangent=vec2f(-normal.y,normal.x);
  let wall=minerMotion(result.xy)*select(gameP.motion.w,1.,grain);
  let hit=max(0.,dot(wall-vel,normal));
  var slide=0.;
  if(grain){
    // A loaded roller grips some of the powder that would otherwise
    // slide freely up the entire side. Leave airborne contacts free.
    let slip=dot(wall-vel,tangent);
    let grip=.10*hit*abs(normal.x)*gameP.motion.y;
    slide=clamp(slip,-grip,grip);
  }else{
    // Vertical impact squeezes water out at both ends of the flat
    // shoe. An ascending dome divides the stream at the crown.
    let width=clamp((result.x-gameP.player.y-PLAYER_W*.5)/6.,-1.,1.);
    let impact=smoothstep(25.,175.,wall.y*normal.y);
    slide=-normal.y*width*min(hit,260.)*impact*.38;
  }
  return vec4f(result.xy,vel+normal*hit+tangent*slide);
}

// v26.11 — guests left the terrain probe. v26.05 ran them through the
// solidRing rollback+reflect path, which is correct for STATIC solids
// only: when a fast-moving ring sweeps over a still particle, the
// particle's own previous position is inside too, the r-sized nudges
// cannot clear a body-sized overlap, and the particle rides INSIDE the
// silhouette until the body passes (a visible through-path), exiting at
// the grid's pinned face velocity (the crown-cannon blowback). Guests
// are handled by the dedicated sweep block in main() instead.

// liquidSolidAt — the 4-point probe ring at radius r. Mirrors the CPU
// liquidSolidAt: each ring point is solid if it is in a solid tile OR
// inside the miner silhouette (Stage 8 — the miner half is now ported).
// Guests are NOT here (v26.11): a deforming moving boundary needs the
// sweep treatment in main(), not static rollback.
fn rockRing(x : f32, y : f32, r : f32) -> bool {
  return terrainSolidAt(x,y+r) || terrainSolidAt(x-r,y) ||
    terrainSolidAt(x+r,y) || terrainSolidAt(x,y-r);
}
fn solidRing(x : f32, y : f32, r : f32) -> bool {
  if (terrainSolidAt(x,     y + r) || pointInMiner(x,     y + r)) { return true; }
  if (terrainSolidAt(x - r, y    ) || pointInMiner(x - r, y    )) { return true; }
  if (terrainSolidAt(x + r, y    ) || pointInMiner(x + r, y    )) { return true; }
  if (terrainSolidAt(x,     y - r) || pointInMiner(x,     y - r)) { return true; }
  return false;
}

// v26.12 — a guest projection is a collision correction, not a teleport.
// Test the whole particle ring along the correction segment at <= r spacing.
// Checking only the destination let a fast/deformed guest choose a clear
// point across an 8 px wall, after the normal terrain pass had already run.
fn guestExitClear(x0 : f32, y0 : f32, x1 : f32, y1 : f32, r : f32) -> bool {
  let dx = x1 - x0;
  let dy = y1 - y0;
  let dist = sqrt(dx * dx + dy * dy);
  let steps = max(1.0, ceil(dist / max(1.0, r)));
  var s : f32 = 1.0;
  loop {
    if (s > steps) { break; }
    let t = s / steps;
    if (solidRing(x0 + dx * t, y0 + dy * t, r)) { return false; }
    s = s + 1.0;
  }
  return true;
}

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid : vec3<u32>) {
  let i = gid.x;
  if (i >= gp.count) { return; }
  let fl = flag[i];
  if (((fl&3u)|((fl>>4u)&4u)) == 5u) { return; }
  // flag bitpack: type[0:1,6] origin[2:3] sleeping[4] frozen[5] rest[8:23].
  // The CPU move loop skips frozen AND sleeping particles (they never
  // call liquidMoveParticle), so the kernel skips exactly that set.
  let sleeping = (fl >> 4u) & 1u;
  let frozen   = (fl >> 5u) & 1u;
  if (frozen != 0u) { return; }
  if (sleeping != 0u && !minerContains(pos[i].xy, COLLIDE_RADIUS) && !bowlSolid(pos[i].x,pos[i].y+COLLIDE_RADIUS)) { return; }
  if (outOfRegion(pos[i].xy)) { return; }   // v14.31 - skip off-region

  let r = COLLIDE_RADIUS;
  // v14.26 — terrain restitution is live in the SimParams uniform.
  let material = ((fl & 3u) | ((fl >> 4u) & 4u));
  let bounce = select(select(sp.coll.x, sp.coll.y, material == 1u), f32(${LIQUID_SNOW_BOUNCE}), material == 5u);

  let pp = pos[i];
  var x  = pp.x;
  var y  = pp.y;
  var vx = pp.z;
  var vy = pp.w;
  // The CPU returns false on a non-finite state and the particle is then
  // removed. On the GPU there is no removal yet — sanitize any non-finite
  // lane to 0 and carry on; the collision probe + world-bounds clamp below
  // still guarantee the particle does not end inside a solid tile.
  // TODO Stage 8 — port the CPU's remove-on-non-finite (needs a compaction
  // pass; the game bridge owns particle add/remove).
  let finiteIn = (x == x) && (y == y) && (vx == vx) && (vy == vy);
  if (!finiteIn) {
    if (x != x) { x = 0.0; }
    if (y != y) { y = 0.0; }
    if (vx != vx) { vx = 0.0; }
    if (vy != vy) { vy = 0.0; }
  }

  // The pre-step position g2p stashed into aux.zw is the rollback target
  // (the CPU's liquidPrevX/PrevY). The CPU uses liquidPrevX[i] || x, so
  // a 0 (falsy) prev falls back to the current position — mirror that.
  let auxv  = aux[i];
  let prevX = select(x, auxv.z, auxv.z != 0.0);
  let prevY = select(y, auxv.w, auxv.w != 0.0);

  // v26.13 — continuous terrain/miner collision. Endpoint-only probing
  // accepted a particle that started before a thin wall and landed clear
  // on its far side. March the complete ring along the G2P segment at
  // sub-radius spacing, stopping at the last clear sample. MAX_VEL keeps
  // normal water to a handful of samples; the 128 ceiling is a corruption
  // backstop for uncapped oil/non-finite recovery paths.
  var moveHit = false;
  let moveDX = x - prevX;
  let moveDY = y - prevY;
  let moveDist = sqrt(moveDX * moveDX + moveDY * moveDY);
  if (moveDist > 0.001) {
    let moveStep = max(0.75, r * 0.75);
    let moveN = min(128.0, max(1.0, ceil(moveDist / moveStep)));
    var moveI : f32 = 1.0;
    var clearX = prevX;
    var clearY = prevY;
    loop {
      if (moveI > moveN) { break; }
      let mt = moveI / moveN;
      let sampleX = prevX + moveDX * mt;
      let sampleY = prevY + moveDY * mt;
      if (rockRing(sampleX, sampleY, r)) {
        x = clearX;
        y = clearY;
        moveHit = true;
        break;
      }
      clearX = sampleX;
      clearY = sampleY;
      moveI = moveI + 1.0;
    }
  } else if (rockRing(x, y, r)) {
    x = prevX;
    y = prevY;
    moveHit = true;
  }

  // On a hit: reflect velocity, bump aeration, then nudge only if the
  // rollback/last-clear point was already embedded by moving geometry.
  if (moveHit) {
    vx = vx * (-bounce);
    vy = vy * (-bounce);
    aux[i].y = min(1.0, auxv.y + 0.12);
    if (rockRing(x, y, r) && !minerContains(vec2<f32>(x, y), r)) {
      // 8 nudge directions (CPU LIQ_NUDGES order), first clear one wins.
      var nudged = false;
      let step = r * 0.9;
      var nx : f32; var ny : f32;
      // (0,-1)
      if (!nudged) { nx = x; ny = y - step;
        if (!rockRing(nx, ny, r)) { x = nx; y = ny; nudged = true; } }
      // (-1,0)
      if (!nudged) { nx = x - step; ny = y;
        if (!rockRing(nx, ny, r)) { x = nx; y = ny; nudged = true; } }
      // (1,0)
      if (!nudged) { nx = x + step; ny = y;
        if (!rockRing(nx, ny, r)) { x = nx; y = ny; nudged = true; } }
      // (0,1)
      if (!nudged) { nx = x; ny = y + step;
        if (!rockRing(nx, ny, r)) { x = nx; y = ny; nudged = true; } }
      // (-1,-1)
      if (!nudged) { nx = x - step; ny = y - step;
        if (!rockRing(nx, ny, r)) { x = nx; y = ny; nudged = true; } }
      // (1,-1)
      if (!nudged) { nx = x + step; ny = y - step;
        if (!rockRing(nx, ny, r)) { x = nx; y = ny; nudged = true; } }
      // (-1,1)
      if (!nudged) { nx = x - step; ny = y + step;
        if (!rockRing(nx, ny, r)) { x = nx; y = ny; nudged = true; } }
      // (1,1)
      if (!nudged) { nx = x + step; ny = y + step;
        if (!rockRing(nx, ny, r)) { x = nx; y = ny; nudged = true; } }
    }
  }

  if (auxv.x < ${LIQUID_DENSITY * 0.55}) {
    let slide = ledgeSlide(vec2f(x,y), r, gp.stepDt);
    if (slide != 0.) {
      x += slide;
      flag[i] = fl & 0xff00004fu;
    }
  }
  if (minerContains(vec2<f32>(x, y), r)) {
    let projected = projectMiner(vec2<f32>(x, y), vec2<f32>(vx, vy), r, false);
    let churn=smoothstep(35.,255.,length(projected.zw-vec2f(vx,vy)));
    aux[i].y=min(1.,aux[i].y+.21*churn);
    x = projected.x; y = projected.y; vx = projected.z; vy = projected.w;
    flag[i] = fl & 0xff00004fu; // preserve liquid identity/heat; clear rest/sleep
  }

  // Preserve the terrain-resolved state. Guest correction runs after the
  // terrain pass, so any rejected correction must return here, not to the
  // pre-G2P position that may itself be on the wrong side of a wall.
  let terrainX = x; let terrainY = y;
  let terrainVX = vx; let terrainVY = vy;
  var guestProjected = false;

  // --- guest sweep (v26.14): collide against the UNION exterior. ---
  // Collect the nearest face from every ring containing this particle, then
  // validate that its projected point is outside every active guest. If the
  // nearest face is hidden inside a touching neighbour, search all candidate
  // edges and choose the shortest terrain-clear route to the union exterior.
  // One projection and one velocity constraint are applied, so guest array
  // order cannot change the result.
  var guestInsideCount : i32 = 0;
  var guestSoft = false;
  var gD2 : f32 = 1e9;
  var gPX : f32 = x; var gPY : f32 = y;
  var gFVX : f32 = 0.0; var gFVY : f32 = 0.0;
  for (var gi : i32 = 0; gi < ${GS_MAX_GUESTS}; gi = gi + 1) {
    if (!guestContainsPoint(gi, x, y)) { continue; }
    guestInsideCount = guestInsideCount + 1;
    let gB = gameP.guests[gi * 2 + 1];
    guestSoft = guestSoft || gB.x > 1.5;
    let gn = i32(gB.y);
    let gBase = gi * ${GS_RING};
    var gj = gn - 1;
    var ringD2 : f32 = 1e9;
    var ringPX : f32 = x; var ringPY : f32 = y;
    var ringFVX : f32 = 0.0; var ringFVY : f32 = 0.0;
    for (var ge : i32 = 0; ge < gn; ge = ge + 1) {
      let pa = gameP.guestPts[gBase + ge];
      let pb = gameP.guestPts[gBase + gj];
      let ex = pb.x - pa.x;
      let ey = pb.y - pa.y;
      let el2 = max(ex * ex + ey * ey, 1e-6);
      let et = clamp(((x - pa.x) * ex + (y - pa.y) * ey) / el2, 0.0, 1.0);
      let qx = pa.x + ex * et;
      let qy = pa.y + ey * et;
      let fvx = pa.z + (pb.z - pa.z) * et;
      let fvy = pa.w + (pb.w - pa.w) * et;
      let dq2 = (x - qx) * (x - qx) + (y - qy) * (y - qy);
      if (guestCandidateWins(dq2, qx, qy, fvx, fvy,
                             ringD2, ringPX, ringPY, ringFVX, ringFVY)) {
        ringD2 = dq2;
        ringPX = qx; ringPY = qy;
        ringFVX = fvx; ringFVY = fvy;
      }
      gj = ge;
    }
    if (guestCandidateWins(ringD2, ringPX, ringPY, ringFVX, ringFVY,
                           gD2, gPX, gPY, gFVX, gFVY)) {
      gD2 = ringD2;
      gPX = ringPX; gPY = ringPY;
      gFVX = ringFVX; gFVY = ringFVY;
    }
  }

  if (guestInsideCount > 0) {
    var gdep = sqrt(gD2);
    var gnx : f32 = 0.0; var gny : f32 = -1.0;
    if (gdep > 0.001) {
      gnx = (gPX - x) / gdep;
      gny = (gPY - y) / gdep;
    }
    var gtx = gPX + gnx * 0.5;
    var gty = gPY + gny * 0.5;
    var canProject = gdep > 0.001 &&
                     !guestAnyContainsPoint(gtx, gty) &&
                     guestExitClear(x, y, gtx, gty, r);

    if (!canProject) {
      // The nearest face is either internal to the union or blocked by
      // terrain/miner. Search exact closest points on every edge belonging
      // to a ring that contains the original particle.
      var uD2 : f32 = 1e9;
      var uPX : f32 = x; var uPY : f32 = y;
      var uFVX : f32 = 0.0; var uFVY : f32 = 0.0;
      for (var ui : i32 = 0; ui < ${GS_MAX_GUESTS}; ui = ui + 1) {
        if (!guestContainsPoint(ui, x, y)) { continue; }
        let uB = gameP.guests[ui * 2 + 1];
        let un = i32(uB.y);
        let uBase = ui * ${GS_RING};
        var uj = un - 1;
        for (var ue : i32 = 0; ue < un; ue = ue + 1) {
          let pa = gameP.guestPts[uBase + ue];
          let pb = gameP.guestPts[uBase + uj];
          uj = ue;
          let ex = pb.x - pa.x;
          let ey = pb.y - pa.y;
          let el2 = max(ex * ex + ey * ey, 1e-6);
          let et = clamp(((x - pa.x) * ex + (y - pa.y) * ey) / el2, 0.0, 1.0);
          let qx = pa.x + ex * et;
          let qy = pa.y + ey * et;
          let ddx = qx - x;
          let ddy = qy - y;
          let dd2 = ddx * ddx + ddy * ddy;
          if (dd2 < 1e-6) { continue; }
          let dl = sqrt(dd2);
          let tx = qx + ddx / dl * 0.5;
          let ty = qy + ddy / dl * 0.5;
          if (guestAnyContainsPoint(tx, ty) ||
              !guestExitClear(x, y, tx, ty, r)) { continue; }
          let fvx = pa.z + (pb.z - pa.z) * et;
          let fvy = pa.w + (pb.w - pa.w) * et;
          if (guestCandidateWins(dd2, qx, qy, fvx, fvy,
                                 uD2, uPX, uPY, uFVX, uFVY)) {
            uD2 = dd2;
            uPX = qx; uPY = qy;
            uFVX = fvx; uFVY = fvy;
          }
        }
      }
      if (uD2 < 1e9) {
        gD2 = uD2;
        gPX = uPX; gPY = uPY;
        gFVX = uFVX; gFVY = uFVY;
        gdep = sqrt(gD2);
        gnx = (gPX - x) / gdep;
        gny = (gPY - y) / gdep;
        gtx = gPX + gnx * 0.5;
        gty = gPY + gny * 0.5;
        canProject = true;
      }
    }

    if (!canProject) {
      // A floor pinch can block the closest point on every edge. Retry the
      // edge midpoints, which mirrors the old squeeze escape but rejects
      // every midpoint hidden inside another guest.
      var oD2 : f32 = 1e9;
      for (var oi : i32 = 0; oi < ${GS_MAX_GUESTS}; oi = oi + 1) {
        if (!guestContainsPoint(oi, x, y)) { continue; }
        let oB = gameP.guests[oi * 2 + 1];
        let on = i32(oB.y);
        let oBase = oi * ${GS_RING};
        var oj = on - 1;
        for (var oe : i32 = 0; oe < on; oe = oe + 1) {
          let pa = gameP.guestPts[oBase + oe];
          let pb = gameP.guestPts[oBase + oj];
          oj = oe;
          let mx = (pa.x + pb.x) * 0.5;
          let my = (pa.y + pb.y) * 0.5;
          let ddx = mx - x;
          let ddy = my - y;
          let dd2 = ddx * ddx + ddy * ddy;
          if (dd2 < 1e-6) { continue; }
          let dl = sqrt(dd2);
          let tx = mx + ddx / dl * 0.5;
          let ty = my + ddy / dl * 0.5;
          if (guestAnyContainsPoint(tx, ty) ||
              !guestExitClear(x, y, tx, ty, r)) { continue; }
          let fvx = (pa.z + pb.z) * 0.5;
          let fvy = (pa.w + pb.w) * 0.5;
          if (guestCandidateWins(dd2, mx, my, fvx, fvy,
                                 oD2, gPX, gPY, gFVX, gFVY)) {
            oD2 = dd2;
            gPX = mx; gPY = my;
            gFVX = fvx; gFVY = fvy;
          }
        }
      }
      if (oD2 < 1e9) {
        gD2 = oD2;
        gdep = sqrt(gD2);
        gnx = (gPX - x) / gdep;
        gny = (gPY - y) / gdep;
        gtx = gPX + gnx * 0.5;
        gty = gPY + gny * 0.5;
        canProject = true;
      }
    }

    // Skin dead-band: a contact shallower than 1.5 px is ring-resample
    // jitter, not a meaningful sweep. Deeper overlaps receive one union
    // face constraint and, if a clear exterior was found, one projection.
    if (gdep > select(1.5, 0.0, guestSoft)) {
      let gvn = (vx - gFVX) * gnx + (vy - gFVY) * gny;
      if (gvn < 0.0) {
        vx = vx - gnx * gvn;
        vy = vy - gny * gvn;
      }
      if (canProject) {
        x = gtx;
        y = gty;
        guestProjected = true;
      }
      if (gvn < -40.0 || gdep > 3.0) {
        aux[i].y = min(1.0, aux[i].y + 0.12);
      }
    }
  }

  // v26.12 — guests used to run after both safety nets: the terrain pass
  // and G2P's MAX_VEL clamp. Reassert both invariants after every guest has
  // had its turn. This also catches overlapping guest rings without letting
  // the second projection strand a particle inside terrain.
  if (guestProjected && solidRing(x, y, r)) {
    x = terrainX; y = terrainY;
    vx = terrainVX; vy = terrainVY;
  }
  if (((fl & 3u) | ((fl >> 4u) & 4u)) != 1u) {
    let guestMaxVel = sp.g2pC.x;
    if (guestMaxVel > 0.0) {
      let guestSp2 = vx * vx + vy * vy;
      let guestMax2 = guestMaxVel * guestMaxVel;
      if (guestSp2 > guestMax2) {
        let guestSc = guestMaxVel / sqrt(guestSp2);
        vx = vx * guestSc;
        vy = vy * guestSc;
      }
    }
  }

  // World-bounds clamp — CPU liquidMoveParticle. x clamps both edges; y
  // only the lower edge ((TOTAL_ROWS+2)*TILE) — there is deliberately NO
  // upper-y clamp, the moon lives at negative world rows.
  if (x < r) { x = r; vx = abs(vx) * bounce; }
  let maxX = gp.worldCols * gp.worldTile - r;
  if (x > maxX) { x = maxX; vx = -abs(vx) * bounce; }
  let maxY = (gp.worldRows + 2.0) * gp.worldTile;
  if (y > maxY) {
    y = (gp.worldRows + 1.0) * gp.worldTile;
    vy = -abs(vy) * bounce;
  }

  // Final sanitize — the CPU return value is the finite check; here just
  // zero any lane that went non-finite so the particle stays usable.
  if (x != x)  { x = r; }
  if (y != y)  { y = 0.0; }
  if (vx != vx) { vx = 0.0; }
  if (vy != vy) { vy = 0.0; }

  pos[i] = bowlProject(vec4f(x,y,vx,vy),r);
}
`;

  var WGSL_SNOW_TERRAIN_RECT_CLEAR = /* wgsl */ `
// Bound all eight probe offsets and every original axis sample center.
// Only a maximum 2x2 tile rectangle is queried; other paths keep the sweep.
fn snowTerrainRectEmpty(first:vec2f, last:vec2f, r:f32)->bool {
  if(any(first!=first)||any(last!=last)||any(abs(first)>vec2f(1e8))||any(abs(last)>vec2f(1e8))||gp.worldTile<=0.){return false;}
  let low=min(first,last)-vec2f(r);let high=max(first,last)+vec2f(r);
  let firstTile=vec2i(floor(low/gp.worldTile));let lastTile=vec2i(floor(high/gp.worldTile));
  let span=lastTile-firstTile+vec2i(1);
  if(any(span<=vec2i(0))||any(span>vec2i(2))){return false;}
  let origin=vec2i(bitcast<i32>(gp.tileOrigC),bitcast<i32>(gp.tileOrigR));
  for(var row=firstTile.y;row<=lastTile.y;row++){
    for(var col=firstTile.x;col<=lastTile.x;col++){
      let local=vec2i(col,row)-origin;
      // The original terrain predicate also treats out-of-mask tiles as air.
      if(any(local<vec2i(0))||local.x>=i32(gp.tileW)||local.y>=i32(gp.tileH)){continue;}
      let index=u32(local.y)*gp.tileW+u32(local.x);
      if(((terrainMask[index>>5u]>>(index&31u))&1u)!=0u){return false;}
    }
  }
  return true;
}
`;
  var WGSL_SNOW_COLLIDE = WGSL_COLLIDE.slice(0, WGSL_COLLIDE.indexOf('@compute')).replace('if (bowlSolid(px,py)) { return true; }','') + /* wgsl */ `
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid : vec3<u32>) {
  let i = gid.x;
  if (i >= gp.count) { return; }
  let fl = flag[i];
  let material = (fl & 3u) | ((fl >> 4u) & 4u);
  if (material != 5u || (fl & 32u) != 0u) { return; }
  let state = pos[i];
  if (outOfRegion(state.xy)) { return; }
  let radius = 2.5 / sqrt(3.2) * 0.5;
  let diagonal = radius * 0.70710678;
  let offsets = array<vec2<f32>, 8>(
    vec2<f32>(0.0, radius), vec2<f32>(0.0, -radius),
    vec2<f32>(-radius, 0.0), vec2<f32>(radius, 0.0),
    vec2<f32>(-diagonal, -diagonal), vec2<f32>(diagonal, -diagonal),
    vec2<f32>(-diagonal, diagonal), vec2<f32>(diagonal, diagonal));
  var p = aux[i].zw;
  var velocity = state.zw;
  var support = aux[i].y;
  var axis = 0u;
  loop {
    if (axis >= 2u) { break; }
    let start = p[axis];
    let delta = state[axis] - start;
    if (delta != 0.0) {
      let steps = max(1u, u32(ceil(abs(delta) / max(0.25, radius * 0.5))));
      var sample = 1u;
      var clear = start;
      var blocked = start;
      var candidate = start + delta / f32(steps);
      var refining = 0u;
      var hit = false;
      var lastCandidate=candidate;
      // Keep the single-sample division quirk and multi-sample multiplication
      // order. Substituting state[axis] changes f32 endpoint rounding.
      if(steps>1u){lastCandidate=start+delta*f32(steps)/f32(steps);}
      var firstCenter=p;firstCenter[axis]=candidate;
      var lastCenter=p;lastCenter[axis]=lastCandidate;
      if(snowTerrainRectEmpty(firstCenter,lastCenter,radius)){
        clear=lastCandidate;
      }else{
      // March and bisection share one ring probe in the compiled call graph.
      // The first blocked sample is followed by eight refinement samples.
      loop {
        var test = p;
        test[axis] = candidate;
        var solid = false;
        var probe = 0u;
        loop {
          if (probe >= 8u) { break; }
          let q = test + offsets[probe];
          if (terrainSolidAt(q.x, q.y)) { solid = true; break; }
          probe = probe + 1u;
        }
        if (solid) {
          blocked = candidate;
          hit = true;
          if (refining == 0u) { refining = 1u; }
        } else {
          clear = candidate;
        }
        if (refining != 0u) {
          if (refining >= 9u) { break; }
          refining = refining + 1u;
          candidate = (clear + blocked) * 0.5;
        } else {
          sample = sample + 1u;
          if (sample > steps) { break; }
          candidate = start + delta * f32(sample) / f32(steps);
        }
      }
      }
      p[axis] = clear;
      if (hit) {
        let normal = select(1.0, -1.0, delta > 0.0);
        let inward = velocity[axis] * normal;
        if (inward < 0.0) {
          velocity[axis] = velocity[axis] - inward * normal;
          let tangent = 1u - axis;
          velocity[tangent] = sign(velocity[tangent]) *
            max(0.0, abs(velocity[tangent]) + inward * 0.35);
        }
        if (axis == 1u && normal < 0.0) { support = 1.0; }
      }
    }
    axis = axis + 1u;
  }
  // Reuse the normal-only moving-hull projection once, outside all sweeps.
  // Only the first floor contact of a grain tick, not its later corrections.
  if (support > 0. && aux[i].y == 0.) { p.x += ledgeSlide(p, radius, sp.local.w); }
  let projected = projectMiner(p, velocity, radius, true);
  if (projected.y < p.y) { support = 1.0; }
  p = projected.xy;
  velocity = projected.zw;
  var x=p.x;var y=p.y;var vx=velocity.x;var vy=velocity.y;let r=radius;
` + WGSL_COLLIDE.slice(WGSL_COLLIDE.indexOf('  // Preserve the terrain-resolved state.'),
  WGSL_COLLIDE.indexOf('  // World-bounds clamp'))
  .replace('if (gdep > select(1.5, 0.0, guestSoft)) {', 'if (gdep > select(r * 0.1, 0.0, guestSoft)) {') + /* wgsl */ `
  p=vec2f(x,y);velocity=vec2f(vx,vy);
  let right = gp.worldCols * gp.worldTile - radius;
  let bottom = gp.worldRows * gp.worldTile - radius;
  if (p.x < radius) { p.x = radius; velocity.x = max(0.0, velocity.x); }
  if (p.x > right) { p.x = right; velocity.x = min(0.0, velocity.x); }
  if (p.y > bottom) { p.y = bottom; velocity.y = min(0.0, velocity.y); support = 1.0; }
  // A straight wall can align a single file of grains perfectly above
  // one another when the floor opens. Let a lightly supported crystal
  // roll inwards. Its next ordinary sweep still checks the rig and rock.
  if((fl&12u)==12u && support>.85 && aux[i].x>1.25 && aux[i].x<2.04 &&
     abs(velocity.x)<2. && gameP.player.x>.5 && gp.worldTile>0.){
    let left=floor(p.x/gp.worldTile)*gp.worldTile;
    let mid=left+gp.worldTile*.5;
    if(abs(abs(p.x-mid)+radius-gp.worldTile*.5)<.05 &&
       terrainSolidAt(left-.5,p.y) && terrainSolidAt(left+gp.worldTile+.5,p.y) &&
       !terrainSolidAt(p.x,p.y+radius+.4)){
      velocity.x=sign(mid-p.x)*mix(9.,4.,smoothstep(1.4,1.95,aux[i].x));
    }
  }
  // Curved bath walls are projected once, outside the terrain sweep.
  // Expanding their transcendental geometry into every sweep probe caused
  // pathological Metal shader compilation on the testing Mac.
  pos[i] = bowlProject(vec4<f32>(p, velocity),radius);
  aux[i] = vec4<f32>(aux[i].x, support, p);
  flag[i] = fl & ~0x00ffff10u;
}
`;

  // Keep the common scalar primary and final response text identical to the
  // existing snow solver. Only failed primary exits enter cooperative work.
  var snowUnionStart = WGSL_COLLIDE.indexOf('  // Preserve the terrain-resolved state.');
  var snowSearchStart = WGSL_COLLIDE.indexOf('    if (!canProject) {', snowUnionStart);
  var snowResponseStart = WGSL_COLLIDE.indexOf('    // Skin dead-band:', snowSearchStart);
  var snowUnionEnd = WGSL_COLLIDE.indexOf('  // World-bounds clamp', snowResponseStart);
  var WGSL_SNOW_PRIMARY = WGSL_COLLIDE.slice(snowUnionStart, snowSearchStart)
    .replace('  var guestInsideCount : i32 = 0;', '  var guestInsideCount : i32 = 0;\n  var guestInsideMask : u32 = 0u;')
    .replace('    guestInsideCount = guestInsideCount + 1;', '    guestInsideCount = guestInsideCount + 1;\n    guestInsideMask |= 1u << u32(gi);');
  var WGSL_SNOW_SEARCH = WGSL_COLLIDE.slice(snowSearchStart, snowResponseStart);
  var WGSL_SNOW_RESPONSE = WGSL_COLLIDE.slice(snowResponseStart, snowUnionEnd)
    .replace('if (gdep > select(1.5, 0.0, guestSoft)) {', 'if (gdep > select(r * 0.1, 0.0, guestSoft)) {');
  var WGSL_SNOW_FINALIZE = WGSL_SNOW_COLLIDE.slice(WGSL_SNOW_COLLIDE.indexOf('  p=vec2f(x,y);velocity=vec2f(vx,vy);'), WGSL_SNOW_COLLIDE.lastIndexOf('}'));
  var WGSL_SNOW_COOPERATIVE = /* wgsl */ `
@group(0) @binding(7) var<storage, read_write> snowFallbackCount : array<atomic<u32>>;
@group(0) @binding(8) var<storage, read_write> snowFallbackIndices : array<u32>;
@group(0) @binding(9) var<storage, read_write> snowDispatchArgs : array<atomic<u32>>;
@group(0) @binding(10) var<storage, read_write> snowGuestCount : array<atomic<u32>>;
@group(0) @binding(11) var<storage, read_write> snowGuestIndices : array<u32>;
@group(0) @binding(12) var<storage, read_write> snowGuestArgs : array<atomic<u32>>;

@compute @workgroup_size(1)
fn resetSnowFallback() {
  atomicStore(&snowFallbackCount[0], 0u);
  atomicStore(&snowFallbackCount[1], 0u);
  atomicStore(&snowFallbackCount[2], 0u);
  atomicStore(&snowFallbackCount[3], 1u);
  atomicStore(&snowDispatchArgs[0], 0u);
  atomicStore(&snowDispatchArgs[1], 0u);
  atomicStore(&snowDispatchArgs[2], 1u);
  atomicStore(&snowGuestCount[0], 0u);
  atomicStore(&snowGuestArgs[0], 0u);
  atomicStore(&snowGuestArgs[1], 1u);
  atomicStore(&snowGuestArgs[2], 1u);
}

struct SnowExitCandidate {
  face : vec4<f32>,
  distance2 : f32,
  valid : u32,
};
struct SnowFallbackWork {
  origin : vec4<f32>,
  face : vec4<f32>,
  projection : vec4<f32>,
  distance2 : f32,
  depth : f32,
  hasInside : u32,
  canProject : u32,
  pendingCount : u32,
};
var<workgroup> snowFallbackWork : SnowFallbackWork;
var<workgroup> snowExitCandidates : array<SnowExitCandidate, 256>;

// Each lane validates one candidate. The original order-sensitive selection
// runs in lane zero after all expensive containment and clearance work finishes.
fn snowExitCandidate(lane : u32, midpoint : bool) -> SnowExitCandidate {
  let invalid = SnowExitCandidate(vec4<f32>(0.0), 0.0, 0u);
  if (lane >= ${GS_MAX_GUESTS * GS_RING}u) { return invalid; }
  let gi = i32(lane) / ${GS_RING};
  let ge = i32(lane) % ${GS_RING};
  let x = snowFallbackWork.origin.x;
  let y = snowFallbackWork.origin.y;
  if (!guestContainsPoint(gi, x, y)) { return invalid; }
  let guestMeta = gameP.guests[gi * 2 + 1];
  let gn = i32(guestMeta.y);
  if (ge >= gn) { return invalid; }
  let previous = select(ge - 1, gn - 1, ge == 0);
  let pa = gameP.guestPts[gi * ${GS_RING} + ge];
  let pb = gameP.guestPts[gi * ${GS_RING} + previous];
  var qx : f32;
  var qy : f32;
  var fvx : f32;
  var fvy : f32;
  if (midpoint) {
    qx = (pa.x + pb.x) * 0.5;
    qy = (pa.y + pb.y) * 0.5;
    fvx = (pa.z + pb.z) * 0.5;
    fvy = (pa.w + pb.w) * 0.5;
  } else {
    let ex = pb.x - pa.x;
    let ey = pb.y - pa.y;
    let el2 = max(ex * ex + ey * ey, 1e-6);
    let et = clamp(((x - pa.x) * ex + (y - pa.y) * ey) / el2, 0.0, 1.0);
    qx = pa.x + ex * et;
    qy = pa.y + ey * et;
    fvx = pa.z + (pb.z - pa.z) * et;
    fvy = pa.w + (pb.w - pa.w) * et;
  }
  let ddx = qx - x;
  let ddy = qy - y;
  let dd2 = ddx * ddx + ddy * ddy;
  if (dd2 < 1e-6) { return invalid; }
  let dl = sqrt(dd2);
  let tx = qx + ddx / dl * 0.5;
  let ty = qy + ddy / dl * 0.5;
  let r = 2.5 / sqrt(3.2) * 0.5;
  if (guestAnyContainsPoint(tx, ty) || !guestExitClear(x, y, tx, ty, r)) { return invalid; }
  return SnowExitCandidate(vec4<f32>(qx,qy,fvx,fvy), dd2, 1u);
}

fn snowAcceptExit(distance2 : f32, face : vec4<f32>) {
  snowFallbackWork.distance2 = distance2;
  snowFallbackWork.face = face;
  let depth = sqrt(distance2);
  let nx = (face.x - snowFallbackWork.origin.x) / depth;
  let ny = (face.y - snowFallbackWork.origin.y) / depth;
  snowFallbackWork.depth = depth;
  snowFallbackWork.projection = vec4<f32>(nx,ny,face.x + nx * 0.5,face.y + ny * 0.5);
  snowFallbackWork.canProject = 1u;
}
`;
  var WGSL_SNOW_COMPACT_SEARCH = WGSL_SNOW_SEARCH
    .replace(`          let dl = sqrt(dd2);
          let tx = qx + ddx / dl * 0.5;
          let ty = qy + ddy / dl * 0.5;
          if (guestAnyContainsPoint(tx, ty) ||
              !guestExitClear(x, y, tx, ty, r)) { continue; }
          let fvx = pa.z + (pb.z - pa.z) * et;
          let fvy = pa.w + (pb.w - pa.w) * et;
`, `          let fvx = pa.z + (pb.z - pa.z) * et;
          let fvy = pa.w + (pb.w - pa.w) * et;
          if (!guestCandidateWins(dd2, qx, qy, fvx, fvy,
                                  uD2, uPX, uPY, uFVX, uFVY)) { continue; }
          let dl = sqrt(dd2);
          let tx = qx + ddx / dl * 0.5;
          let ty = qy + ddy / dl * 0.5;
          if (guestAnyContainsPoint(tx, ty) ||
              !guestExitClear(x, y, tx, ty, r)) { continue; }
`)
    .replace(`          let dl = sqrt(dd2);
          let tx = mx + ddx / dl * 0.5;
          let ty = my + ddy / dl * 0.5;
          if (guestAnyContainsPoint(tx, ty) ||
              !guestExitClear(x, y, tx, ty, r)) { continue; }
          let fvx = (pa.z + pb.z) * 0.5;
          let fvy = (pa.w + pb.w) * 0.5;
`, `          let fvx = (pa.z + pb.z) * 0.5;
          let fvy = (pa.w + pb.w) * 0.5;
          if (!guestCandidateWins(dd2, mx, my, fvx, fvy,
                                  oD2, gPX, gPY, gFVX, gFVY)) { continue; }
          let dl = sqrt(dd2);
          let tx = mx + ddx / dl * 0.5;
          let ty = my + ddy / dl * 0.5;
          if (guestAnyContainsPoint(tx, ty) ||
              !guestExitClear(x, y, tx, ty, r)) { continue; }
`);
  // Primary failures cache exact selected geometry and origin containment.
  // One record per pending queue index is written before the fallback pass.
  var WGSL_SNOW_PRIMARY_CACHE = /* wgsl */ `
struct SnowPrimaryCache { face:vec4f, geometry:vec4f, destination:vec2f, insideMask:u32, soft:u32 };
@group(0) @binding(13) var<storage,read_write> snowPrimaryCache:array<SnowPrimaryCache>;
`;
  var WGSL_SNOW_CACHED_SEARCH = WGSL_SNOW_COMPACT_SEARCH
    .replace('if (!guestContainsPoint(ui, x, y)) { continue; }', 'if ((guestInsideMask & (1u << u32(ui))) == 0u) { continue; }')
    .replace('if (!guestContainsPoint(oi, x, y)) { continue; }', 'if ((guestInsideMask & (1u << u32(oi))) == 0u) { continue; }');
  // Compact fallback: one queued grain per lane, unchanged candidate order.
  var WGSL_SNOW_FALLBACK_QUEUE = WGSL_SNOW_COOPERATIVE.slice(0, WGSL_SNOW_COOPERATIVE.indexOf('struct SnowExitCandidate'))
    .replace('atomicStore(&snowDispatchArgs[1], 0u);', 'atomicStore(&snowDispatchArgs[1], 1u);') + WGSL_SNOW_PRIMARY_CACHE;
  WGSL_SNOW_COLLIDE = WGSL_SNOW_FALLBACK_QUEUE + WGSL_SNOW_COLLIDE.replace(WGSL_SNOW_SEARCH, /* wgsl */ `
    if (!canProject) {
      pos[i] = vec4<f32>(x,y,vx,vy);
      aux[i] = vec4<f32>(aux[i].x,support,x,y);
      let pending = atomicAdd(&snowFallbackCount[0], 1u);
      snowFallbackIndices[pending] = i;
      snowPrimaryCache[pending] = SnowPrimaryCache(vec4f(gPX,gPY,gFVX,gFVY),
        vec4f(gD2,gdep,gnx,gny),vec2f(gtx,gty),guestInsideMask,select(0u,1u,guestSoft));
      atomicMax(&snowDispatchArgs[0], pending / 32u + 1u);
      return;
    }

`) + /* wgsl */ `
@compute @workgroup_size(32)
fn snowFallback(@builtin(global_invocation_id) gid : vec3<u32>) {
  if (gid.x >= atomicLoad(&snowFallbackCount[0])) { return; }
  let i = snowFallbackIndices[gid.x];
  let fl = flag[i];
  let state = pos[i];
  var p = state.xy;var velocity = state.zw;var support = aux[i].y;
  var x=state.x;var y=state.y;var vx=state.z;var vy=state.w;
  let radius = 2.5 / sqrt(3.2) * 0.5;let r=radius;
  let cached=snowPrimaryCache[gid.x];
  let terrainX=x;let terrainY=y;let terrainVX=vx;let terrainVY=vy;
  var guestProjected=false;
  let guestInsideMask=cached.insideMask;
  let guestSoft=cached.soft != 0u;
  var gD2=cached.geometry.x;
  var gPX=cached.face.x;var gPY=cached.face.y;
  var gFVX=cached.face.z;var gFVY=cached.face.w;
  // Only failed, non-slop primary results enter this queue.
  if (true) {
    var gdep=cached.geometry.y;var gnx=cached.geometry.z;var gny=cached.geometry.w;
    var gtx=cached.destination.x;var gty=cached.destination.y;var canProject=false;
` + WGSL_SNOW_CACHED_SEARCH + WGSL_SNOW_RESPONSE + WGSL_SNOW_FINALIZE + /* wgsl */ `
}
`;

  // Snow may retain legal shallow overlap only on a union exterior face.
  // A grain can belong to one ring while that ring's nearest face is hidden
  // inside a neighboring ring, so count alone cannot certify the surface.
  WGSL_SNOW_COLLIDE = WGSL_SNOW_COLLIDE
    .replaceAll('  var gD2 : f32 = 1e9;', '  var gD2 : f32 = 1e9;\n  var gOwner : i32 = -1;')
    .replaceAll('      gD2 = ringD2;', '      gD2 = ringD2;\n      gOwner = gi;')
    .replaceAll('  if (guestInsideCount > 0) {', `
  var guestLegalSlop = !guestSoft && guestInsideCount == 1 && sqrt(gD2) <= r * 0.1;
  if (guestLegalSlop) {
    for (var other : i32 = 0; other < ${GS_MAX_GUESTS}; other = other + 1) {
      if (other != gOwner && guestContainsPoint(other, gPX, gPY)) {
        guestLegalSlop = false;
        break;
      }
    }
  }
  if (guestInsideCount > 0 && !guestLegalSlop) {`);

  WGSL_SNOW_COLLIDE = WGSL_SNOW_COLLIDE
    .replace('  var guestInsideCount : i32 = 0;', '  var guestInsideCount : i32 = 0;\n  var guestInsideMask : u32 = 0u;')
    .replace('    guestInsideCount = guestInsideCount + 1;', '    guestInsideCount = guestInsideCount + 1;\n    guestInsideMask |= 1u << u32(gi);');

  // Keep the common terrain sweep separate from polygon work. Only grains
  // inside a guest's existing padded bounds enter the compact primary queue.
  var snowTerrainUnionStart = WGSL_SNOW_COLLIDE.indexOf('  // Preserve the terrain-resolved state.');
  var snowTerrainFinalStart = WGSL_SNOW_COLLIDE.indexOf('  p=vec2f(x,y);velocity=vec2f(vx,vy);',snowTerrainUnionStart);
  var snowCompactUnion = WGSL_SNOW_COLLIDE.slice(snowTerrainUnionStart,snowTerrainFinalStart);
  var snowNoGuestTail = snowCompactUnion.slice(snowCompactUnion.indexOf('  // v26.12'));
  var snowNoGuestState = '  let terrainX=x;let terrainY=y;let terrainVX=vx;let terrainVY=vy;var guestProjected=false;\n';
  var snowTerrainQueue = /* wgsl */ `
  var nearGuest = false;
  for (var gi:i32=0;gi<${GS_MAX_GUESTS};gi=gi+1) {
    let a=gameP.guests[gi*2];let b=gameP.guests[gi*2+1];
    let padding=select(4.0,0.0,b.x>1.5);
    if (b.x>=0.5 && abs(x-a.x)<=a.z+padding && abs(y-a.y)<=a.w+padding) { nearGuest=true;break; }
  }
  if (nearGuest) {
    pos[i]=vec4<f32>(x,y,vx,vy);
    aux[i]=vec4<f32>(aux[i].x,support,x,y);
    let pending=atomicAdd(&snowGuestCount[0],1u);
    snowGuestIndices[pending]=i;
    atomicMax(&snowGuestArgs[0],pending/32u+1u);
    return;
  }
`;
  WGSL_SNOW_COLLIDE = WGSL_SNOW_COLLIDE.slice(0,snowTerrainUnionStart) + snowTerrainQueue + snowNoGuestState + snowNoGuestTail + WGSL_SNOW_COLLIDE.slice(snowTerrainFinalStart) + /* wgsl */ `
@compute @workgroup_size(32)
fn snowGuestPrimary(@builtin(global_invocation_id) gid:vec3<u32>) {
  if (gid.x>=atomicLoad(&snowGuestCount[0])) { return; }
  let i=snowGuestIndices[gid.x];let fl=flag[i];
  let state=pos[i];var p=state.xy;var velocity=state.zw;var support=aux[i].y;
  let radius=2.5/sqrt(3.2)*0.5;let r=radius;
  var x=p.x;var y=p.y;var vx=velocity.x;var vy=velocity.y;
` + snowCompactUnion + WGSL_SNOW_FINALIZE + /* wgsl */ `
}
`;

  // A clear tile rectangle proves every existing ray sample is clear.
  // Use the first and last sampled centers, because the origin itself is
  // deliberately excluded from guest escape clearance. Near the rig, or
  // whenever any tile could obstruct the path, retain all original samples.
  var snowExitStart = WGSL_SNOW_COLLIDE.indexOf('fn guestExitClear(');
  var snowExitEnd = WGSL_SNOW_COLLIDE.indexOf('\n@compute', snowExitStart);
  var WGSL_SNOW_EXIT_CLEAR = /* wgsl */ `
fn guestExitClear(x0 : f32, y0 : f32, x1 : f32, y1 : f32, r : f32) -> bool {
  let dx = x1 - x0;
  let dy = y1 - y0;
  let dist = sqrt(dx * dx + dy * dy);
  let steps = max(1.0, ceil(dist / max(1.0, r)));
  // One-sample exits already cost just one probe; avoid broadphase work.
  if (steps > 1.0) {
  let first = vec2<f32>(x0 + dx * (1.0 / steps), y0 + dy * (1.0 / steps));
  let last = vec2<f32>(x0 + dx, y0 + dy);
  let low = min(first, last);
  let high = max(first, last);
  var nearMiner = false;
  if (gameP.player.x >= 0.5) {
    // Extra padding makes this a conservative rejection in world space;
    // the original predicate maps the ring probes into mirrored rig space.
    let pad = vec2<f32>(r + 1.0);
    nearMiner = all(high >= gameP.rigBounds.xy - pad) && all(low <= gameP.rigBounds.zw + pad);
  }
  if (!nearMiner) {
    let origin = vec2<i32>(bitcast<i32>(gp.tileOrigC), bitcast<i32>(gp.tileOrigR));
    let bounds = vec2<i32>(i32(gp.tileW), i32(gp.tileH));
    let firstTile = max(vec2<i32>(floor((low - vec2<f32>(r)) / gp.worldTile)) - origin, vec2<i32>(0));
    let through = min(vec2<i32>(floor((high + vec2<f32>(r)) / gp.worldTile)) - origin, bounds - vec2<i32>(1));
    let extent = max(through - firstTile + vec2<i32>(1), vec2<i32>(0));
    if (extent.x * extent.y <= 64) {
      var clear = true;
      for (var row = firstTile.y; row <= through.y; row = row + 1) {
        for (var col = firstTile.x; col <= through.x; col = col + 1) {
          let index = u32(row) * gp.tileW + u32(col);
          if (((terrainMask[index >> 5u] >> (index & 31u)) & 1u) != 0u) {
            clear = false;
            break;
          }
        }
        if (!clear) { break; }
      }
      if (clear) { return true; }
    }
  }
  }
  // A blocked endpoint rejects the same path immediately. Every other
  // sample is still visited, with the original arithmetic and spacing.
  var s = steps;
  loop {
    let t = s / steps;
    if (solidRing(x0 + dx * t, y0 + dy * t, r)) { return false; }
    s = select(s + 1.0, 1.0, s == steps);
    if (s >= steps) { break; }
  }
  return true;
}
`;
  WGSL_SNOW_COLLIDE = WGSL_SNOW_COLLIDE.slice(0, snowExitStart) +
    WGSL_SNOW_EXIT_CLEAR + WGSL_SNOW_COLLIDE.slice(snowExitEnd) + WGSL_SNOW_TERRAIN_RECT_CLEAR;

  // Ordinary liquid keeps its original terrain path and response. Only a
  // failed primary guest exit enters the compact search. Derive this
  // after snow assembly so the snow shader remains byte-identical.
  var WGSL_LIQUID_PRIMARY = WGSL_COLLIDE.slice(snowUnionStart, snowSearchStart)
    .replace('  var guestInsideCount : i32 = 0;', '  var guestInsideCount : i32 = 0;\n  var guestInsideMask : u32 = 0u;')
    .replace('    guestInsideCount = guestInsideCount + 1;', '    guestInsideCount = guestInsideCount + 1;\n    guestInsideMask |= 1u << u32(gi);');
  var WGSL_LIQUID_RESPONSE = WGSL_COLLIDE.slice(snowResponseStart, snowUnionEnd);
  var WGSL_LIQUID_FINALIZE = WGSL_COLLIDE.slice(snowUnionEnd, WGSL_COLLIDE.lastIndexOf('}'));
  var WGSL_LIQUID_FALLBACK_QUEUE = WGSL_SNOW_COOPERATIVE.slice(0, WGSL_SNOW_COOPERATIVE.indexOf('struct SnowExitCandidate'))
    .replace(/^@group\(0\) @binding\((10|11|12)\)[^\n]*\n/gm, '')
    .replace(/^  atomicStore\(&snowGuest[^\n]*\n/gm, '')
    .replaceAll('snow', 'liquid')
    .replaceAll('Snow', 'Liquid')
    .replace('atomicStore(&liquidDispatchArgs[1], 0u);', 'atomicStore(&liquidDispatchArgs[1], 1u);');
  var WGSL_LIQUID_SEARCH = WGSL_SNOW_SEARCH
    .replace("          if (guestAnyContainsPoint(tx, ty) ||\n              !guestExitClear(x, y, tx, ty, r)) { continue; }\n          let fvx = pa.z + (pb.z - pa.z) * et;\n          let fvy = pa.w + (pb.w - pa.w) * et;\n", "          let fvx = pa.z + (pb.z - pa.z) * et;\n          let fvy = pa.w + (pb.w - pa.w) * et;\n          if (!guestCandidateWins(dd2, qx, qy, fvx, fvy,\n                                  uD2, uPX, uPY, uFVX, uFVY)) { continue; }\n          if (guestAnyContainsPoint(tx, ty) ||\n              !guestExitClear(x, y, tx, ty, r)) { continue; }\n")
    .replace("          if (guestAnyContainsPoint(tx, ty) ||\n              !guestExitClear(x, y, tx, ty, r)) { continue; }\n          let fvx = (pa.z + pb.z) * 0.5;\n          let fvy = (pa.w + pb.w) * 0.5;\n", "          let fvx = (pa.z + pb.z) * 0.5;\n          let fvy = (pa.w + pb.w) * 0.5;\n          if (!guestCandidateWins(dd2, mx, my, fvx, fvy,\n                                  oD2, gPX, gPY, gFVX, gFVY)) { continue; }\n          if (guestAnyContainsPoint(tx, ty) ||\n              !guestExitClear(x, y, tx, ty, r)) { continue; }\n");
  var WGSL_LIQUID_CACHED_SEARCH = WGSL_LIQUID_SEARCH
    .replace('if (!guestContainsPoint(ui, x, y)) { continue; }', 'if ((guestInsideMask & (1u << u32(ui))) == 0u) { continue; }')
    .replace('if (!guestContainsPoint(oi, x, y)) { continue; }', 'if ((guestInsideMask & (1u << u32(oi))) == 0u) { continue; }');
  var WGSL_LIQUID_COLLIDE = WGSL_LIQUID_FALLBACK_QUEUE + WGSL_SNOW_PRIMARY_CACHE + WGSL_COLLIDE
    .replace(WGSL_COLLIDE.slice(snowUnionStart, snowSearchStart), WGSL_LIQUID_PRIMARY)
    .replace(WGSL_SNOW_SEARCH, /* wgsl */ `
    if (!canProject) {
      // Terrain has already updated aux and flags. Preserve those writes,
      // then defer guest response, bounds and bowl projection together.
      pos[i] = vec4<f32>(x, y, vx, vy);
      let pending = atomicAdd(&liquidFallbackCount[0], 1u);
      liquidFallbackIndices[pending] = i;
      snowPrimaryCache[pending] = SnowPrimaryCache(vec4f(gPX,gPY,gFVX,gFVY),
        vec4f(gD2,gdep,gnx,gny),vec2f(gtx,gty),guestInsideMask,select(0u,1u,guestSoft));
      atomicMax(&liquidDispatchArgs[0], pending / 32u + 1u);
      return;
    }

`) + /* wgsl */ `
// Compact fallback: one queued particle per lane, original candidate order.
@compute @workgroup_size(32)
fn liquidCompactFallback(@builtin(global_invocation_id) gid : vec3<u32>) {
  if (gid.x >= atomicLoad(&liquidFallbackCount[0])) { return; }
  let i = liquidFallbackIndices[gid.x];
  let fl = flag[i];
  let state = pos[i];
  var x=state.x;var y=state.y;var vx=state.z;var vy=state.w;
  let r = COLLIDE_RADIUS;
  let material = ((fl & 3u) | ((fl >> 4u) & 4u));
  let bounce = select(select(sp.coll.x, sp.coll.y, material == 1u), f32(${LIQUID_SNOW_BOUNCE}), material == 5u);
  let cached = snowPrimaryCache[gid.x];
  let terrainX=x;let terrainY=y;let terrainVX=vx;let terrainVY=vy;
  var guestProjected=false;
  let guestInsideMask=cached.insideMask;
  let guestSoft=cached.soft != 0u;
  var gD2=cached.geometry.x;
  var gPX=cached.face.x;var gPY=cached.face.y;
  var gFVX=cached.face.z;var gFVY=cached.face.w;
  if (true) {
    var gdep=cached.geometry.y;var gnx=cached.geometry.z;var gny=cached.geometry.w;
    var gtx=cached.destination.x;var gty=cached.destination.y;var canProject=false;
` + WGSL_LIQUID_CACHED_SEARCH + WGSL_LIQUID_RESPONSE + WGSL_LIQUID_FINALIZE + /* wgsl */ `
}
`;

  // The rectangle proof and obstruction predicates are material-independent.
  var liquidExitStart=WGSL_LIQUID_COLLIDE.indexOf('fn guestExitClear(');
  var liquidExitEnd=WGSL_LIQUID_COLLIDE.indexOf('\n@compute',liquidExitStart);
  WGSL_LIQUID_COLLIDE=WGSL_LIQUID_COLLIDE.slice(0,liquidExitStart)+
    WGSL_SNOW_EXIT_CLEAR.replace('  if (!nearMiner) {', `
  var nearBowl=false;
  let probeLow=low-vec2f(r);let probeHigh=high+vec2f(r);
  for(var bi=0;bi<5;bi=bi+1){
    let b=sp.bowls[bi];
    if(b.w>0.0 && probeHigh.x>=b.x && probeLow.x<=b.y &&
       probeHigh.y>=b.z-16.0 && probeLow.y<=b.z+b.w+32.0){nearBowl=true;break;}
  }
  if (!nearMiner && !nearBowl) {`)+WGSL_LIQUID_COLLIDE.slice(liquidExitEnd);

  // The game's own liquid collision: the text above with a cheaper way to ask
  // the same question, and one workgroup per blocked particle in its fallback.
  // Machine and toy variants keep patching the plain text.
  var WGSL_NEAR_WALLS = /* wgsl */ `
// Only rock rolls a step back. Handle the moving miner separately.
// Near a wall, test the ring against four
// tile bits instead of reading the terrain again for every probe. Curved bath
// walls, long steps and invalid positions keep the complete probe.
struct NearWalls { first : vec2<f32>, bits : u32, plain : bool };
fn wallTile(tile : vec2<i32>) -> u32 {
  if (any(tile < vec2<i32>(0)) || tile.x >= i32(gp.tileW) || tile.y >= i32(gp.tileH)) { return 0u; }
  let index = u32(tile.y) * gp.tileW + u32(tile.x);
  if (partialTile(index)) { return 16u; }
  return (terrainMask[index >> 5u] >> (index & 31u)) & 1u;
}
fn nearWalls(a : vec2<f32>, b : vec2<f32>, r : f32) -> NearWalls {
  let unknown = NearWalls(vec2<f32>(0.0), 0u, false);
  if (sp.bowls[0].w > 0.0 || sp.bowls[1].w > 0.0 || sp.bowls[2].w > 0.0 || sp.bowls[3].w > 0.0 || sp.bowls[4].w > 0.0) { return unknown; }
  if (any(a != a) || any(b != b) || any(abs(a) > vec2<f32>(1e8)) || any(abs(b) > vec2<f32>(1e8)) || gp.worldTile <= 0.0) { return unknown; }
  // A nudge moves at most 0.9 r before the ring is tested again.
  let reach = vec2<f32>(r * 2.0 + 0.01);
  let low = min(a, b) - reach; let high = max(a, b) + reach;
  let first = floor(low / gp.worldTile); let last = floor(high / gp.worldTile);
  if (any(last - first > vec2<f32>(1.0))) { return unknown; }
  let tile = vec2<i32>(first) - vec2<i32>(bitcast<i32>(gp.tileOrigC), bitcast<i32>(gp.tileOrigR));
  let bits = wallTile(tile) | (wallTile(tile + vec2<i32>(1, 0)) << 1u) |
    (wallTile(tile + vec2<i32>(0, 1)) << 2u) | (wallTile(tile + vec2<i32>(1, 1)) << 3u);
  return NearWalls(first, bits, bits < 16u);
}
fn ringHits(walls : NearWalls, x : f32, y : f32, r : f32) -> bool {
  if (!walls.plain) { return rockRing(x, y, r); }
  if (walls.bits != 0u) {
    let column = floor(vec4<f32>(x, x - r, x + r, x) / gp.worldTile) - walls.first.x;
    let row = floor(vec4<f32>(y + r, y, y, y - r) / gp.worldTile) - walls.first.y;
    if (any(((vec4<u32>(walls.bits) >> vec4<u32>(row * 2.0 + column)) & vec4<u32>(1u)) != vec4<u32>(0u))) { return true; }
  }
  return false;
}
`;
  function liquidGameCollide() {
    var source = WGSL_LIQUID_COLLIDE;
    var start = source.indexOf('  var moveHit = false;'), end = source.indexOf('  if (minerContains(vec2<f32>(x, y), r)) {', start);
    var march = '  if (moveDist > 0.001) {';
    if (start < 0 || end <= start || source.slice(start, end).split(march).length !== 2) throw new Error('liquid collide source differs');
    var response = '  let walls = nearWalls(vec2<f32>(prevX, prevY), vec2<f32>(x, y), r);\n' +
      source.slice(start, end).replace(/\brockRing\(/g, 'ringHits(walls, ').replace(march,
        '  if (walls.plain && walls.bits == 0u) {\n    // Nothing to touch along this step.\n  } else if (moveDist > 0.001) {');
    source = source.slice(0, start) + response + source.slice(end);
    var at = source.indexOf('fn guestExitClear(');
    return source.slice(0, at) + WGSL_NEAR_WALLS + source.slice(at) + WGSL_GUEST_ESCAPE +
      guestEscapeEntry('liquidEscape', 'liquidFallbackCount', 'liquidFallbackIndices', '',
        '    let r = COLLIDE_RADIUS;\n    let material = ((fl & 3u) | ((fl >> 4u) & 4u));\n' +
        '    let bounce = select(select(sp.coll.x, sp.coll.y, material == 1u), f32(' + LIQUID_SNOW_BOUNCE + '), material == 5u);\n',
        WGSL_LIQUID_RESPONSE + WGSL_LIQUID_FINALIZE);
  }

  /* ---- WGSL — min-separation (anti-clump) pass (v24.185) --------------
   * Runs once per substep right after buildGrid (fresh count-sort grid). For
   * each OVER-DENSE particle (a knot), walk its 3x3 grid cells and push it away
   * from any neighbour closer than DMIN, so particles can never pack tighter
   * than DMIN — an over-pressured knot physically can't form or persist. Jacobi
   * positional separation (read neighbours, write own pos); one iteration per
   * substep, converges over frames. Below ODEN only exact coincidences in the
   * same bucket are separated. Oversized buckets use weighted stratified
   * samples, bounding work per particle under extreme jet compression. The in-place
   * read of neighbour positions can tear by at most one displacement (~1px) and
   * is benign for a relaxation. Reads the grid built by buildGrid: cellCount /
   * cellStart / sortedIdx + GridParams. -------------------------------------- */
  var WGSL_DECLUMP = /* wgsl */ `
// paramsBuf (binding 0) is the SHARED uniform: computeGridBounds writes the
// grid lanes (0-10,16-19) and computeTerrainBounds writes the terrain rect
// (lanes 12-15), both before the substep loop, so the same view the collide
// kernel uses (P2GParams) gives us grid + terrain here. The terrainMask
// (binding 7) is the collide kernel's 1-bit-per-tile solidity mask.
struct DeclumpParams {
  count:u32, gridW:u32, gridH:u32, originX:u32, originY:u32, cells:u32,
  stepDt:f32, invCell:f32,
  worldCols:f32, worldTile:f32, worldRows:f32, boreWords: u32,
  tileOrigC:u32, tileOrigR:u32, tileW:u32, tileH:u32,
  region : vec4<f32>,
};
@group(0) @binding(0) var<uniform> gp : DeclumpParams;
@group(0) @binding(1) var<storage, read_write> pos : array<vec4<f32>>;
@group(0) @binding(2) var<storage, read> aux : array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> flag : array<u32>;
@group(0) @binding(4) var<storage, read> cellCount : array<u32>;
@group(0) @binding(5) var<storage, read> cellStart : array<u32>;
@group(0) @binding(6) var<storage, read> sortedIdx : array<u32>;
@group(0) @binding(7) var<storage, read> terrainMask : array<u32>;
const CELL : f32 = ${LIQUID_CELL_DEFAULT};
const DMIN : f32 = ${LIQUID_DECLUMP_DMIN};
const STR  : f32 = ${LIQUID_DECLUMP_STRENGTH};
const ODEN : f32 = ${LIQUID_DECLUMP_OVERDENSE};
const RAD  : f32 = ${LIQUID_COLLIDE_RADIUS};

// Same terrain probe the collide kernel uses (1 bit/tile, row-major over the
// [tileOrigC..+tileW) x [tileOrigR..+tileH) rect; out-of-rect reads non-solid).
fn declumpSolidAt(px : f32, py : f32) -> bool {
  let oc = bitcast<i32>(gp.tileOrigC);
  let orow = bitcast<i32>(gp.tileOrigR);
  let tc = i32(floor(px / gp.worldTile)) - oc;
  let tr = i32(floor(py / gp.worldTile)) - orow;
  if (tc < 0 || tr < 0 || tc >= i32(gp.tileW) || tr >= i32(gp.tileH)) { return false; }
  let idx = u32(tr) * gp.tileW + u32(tc);
  let word = terrainMask[idx >> 5u];
  return ((word >> (idx & 31u)) & 1u) != 0u && !boreOpen(idx, vec2f(px,py));
}
${terrainBoreWGSL('gp', 'terrainMask')}

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid : vec3<u32>) {
  let i = gid.x;
  if (i >= gp.count) { return; }
  let fl = flag[i];
  if (((fl & 3u) | ((fl >> 4u) & 4u)) == 5u) { return; } // independent grain contacts
  if (((fl >> 5u) & 1u) != 0u) { return; }   // frozen
  let dense = aux[i].x >= ODEN;
  let p = pos[i].xy;
  let ox = bitcast<i32>(gp.originX);
  let oy = bitcast<i32>(gp.originY);
  let cx = i32(floor(p.x / CELL)) - ox;
  let cy = i32(floor(p.y / CELL)) - oy;
  let gw = i32(gp.gridW);
  let gh = i32(gp.gridH);
  if (cx < 1 || cy < 1 || cx >= gw - 1 || cy >= gh - 1) { return; }
  // Below the over-density gate, only exact overlaps need recovery. They
  // share this one bucket; normal low-density neighbours are never moved.
  if (!dense && cellCount[u32(cy * gw + cx)] < 2u) { return; }
  var push = vec2<f32>(0.0, 0.0);
  let dmin2 = DMIN * DMIN;
  let reach = select(0, 1, dense);
  for (var dy = -reach; dy <= reach; dy = dy + 1) {
    for (var dx = -reach; dx <= reach; dx = dx + 1) {
      let c = u32((cy + dy) * gw + (cx + dx));
      let st = cellStart[c];
      let cn = cellCount[c];
      // A jet can pack thousands into one bucket. Walking all pairs then
      // costs quadratically, although the relaxation move is still capped
      // at one cell. Keep the exact walk through 128 neighbours; above that,
      // sample across the ENTIRE bucket and weight by the represented count.
      // Independent per-particle phases avoid choosing the same neighbours
      // for every particle. Pressure, velocity and particle count are intact.
      let samples = min(cn, 128u);
      let stride = f32(cn) / f32(max(samples, 1u));
      var phase = 0.0;
      if (cn > samples) {
        var h = i * 747796405u + c * 2891336453u;
        h = (h ^ (h >> 16u)) * 2246822519u;
        phase = f32((h ^ (h >> 13u)) & 65535u) / 65536.0;
      }
      // Four neighbours are fetched and tested together. One at a time, the
      // longest lane in a packed knot held the pass up for a thousand chained
      // reads. Pairs, order and weights are unchanged.
      for (var k = 0u; k < samples; k = k + 4u) {
        let at4 = vec4<u32>(k) + vec4<u32>(0u, 1u, 2u, 3u);
        let slot4 = min(vec4<u32>((vec4<f32>(at4) + phase) * stride), vec4<u32>(cn - 1u)) + st;
        let id4 = vec4<u32>(sortedIdx[slot4.x], sortedIdx[slot4.y], sortedIdx[slot4.z], sortedIdx[slot4.w]);
        let q4 = mat4x2<f32>(pos[id4.x].xy, pos[id4.y].xy, pos[id4.z].xy, pos[id4.w].xy);
        let fl4 = vec4<u32>(flag[id4.x], flag[id4.y], flag[id4.z], flag[id4.w]);
        let dx4 = p.x - vec4<f32>(q4[0].x, q4[1].x, q4[2].x, q4[3].x);
        let dy4 = p.y - vec4<f32>(q4[0].y, q4[1].y, q4[2].y, q4[3].y);
        let dd4 = dx4 * dx4 + dy4 * dy4;
        let near4 = (at4 < vec4<u32>(samples)) & (id4 != vec4<u32>(i)) & (dd4 < vec4<f32>(dmin2)) &
          (((fl4 & vec4<u32>(3u)) | ((fl4 >> vec4<u32>(4u)) & vec4<u32>(4u))) != vec4<u32>(5u));
        let apart4 = near4 & (dd4 > vec4<f32>(1e-8));
        let dist4 = sqrt(max(dd4, vec4<f32>(1e-8)));
        let w4 = select(vec4<f32>(0.0), (DMIN - dist4) / dist4, apart4 & vec4<bool>(dense));
        push = push + vec2<f32>(dot(dx4, w4), dot(dy4, w4)) * (0.5 * stride);
        // Coincident pairs are rare; only they need the per-pair direction.
        let same4 = near4 & !apart4;
        if (!any(same4)) { continue; }
        for (var lane = 0u; lane < 4u; lane = lane + 1u) {
          if (!same4[lane]) { continue; }
          // Prolonged compression can put particles at the exact same
          // position. Skipping distance zero made that stack permanent:
          // every member then gathered the same velocity forever. Give
          // only coincident pairs a stable, opposite separation direction.
          let j = id4[lane];
          var pair = min(i, j) * 747796405u + max(i, j) * 2891336453u;
          pair = (pair ^ (pair >> 16u)) * 2246822519u;
          pair = pair ^ (pair >> 13u);
          let axis = vec2<f32>(f32(pair & 65535u) + 0.5, f32(pair >> 16u) + 0.5) / 32768.0 - 1.0;
          let unit = normalize(axis) * select(-1.0, 1.0, i < j);
          push = push + unit * (DMIN * 0.5 * stride);
        }
      }
    }
  }
  // v24.186 — TERRAIN CLAMP. A knot packed against a wall has all its
  // neighbours on the open side, so "away from neighbours" points INTO the
  // wall; an unclamped push drove water into the dirt (the owner's bleed).
  // Move each axis only if the particle's LEADING EDGE (centre +/- radius in
  // the push direction) stays out of solid, so a wall-packed knot spreads
  // ALONG / away from the wall into open water but never penetrates it. The
  // collide pass still resolves the fine radius after.
  // v15.0 — cap the relaxation move at one cell per substep. A degenerate
  // fully-coincident knot could sum a push of several cells in one step;
  // the Jacobi relaxation converges over frames either way, and the cap is
  // what lets the sparse grid's block marking (+/-2 cells around the
  // pre-declump stencil base) provably cover every post-declump splat.
  var mv = push * STR;
  mv.x = clamp(mv.x, -CELL, CELL);
  mv.y = clamp(mv.y, -CELL, CELL);
  let cand = p + mv;
  var np = p;
  let dxm = cand.x - p.x;
  if (dxm != 0.0) {
    let edge = cand.x + select(-RAD, RAD, dxm > 0.0);
    if (!declumpSolidAt(edge, p.y)) { np.x = cand.x; }
  }
  let dym = cand.y - p.y;
  if (dym != 0.0) {
    let edge = cand.y + select(-RAD, RAD, dym > 0.0);
    if (!declumpSolidAt(np.x, edge)) { np.y = cand.y; }
  }
  pos[i] = vec4<f32>(np, pos[i].z, pos[i].w);
}
`;

  /* ---- WGSL — Stage 7 particle renderer ------------------------------
   * One instanced soft-disc draw per particle: a 6-vertex unit quad, the
   * instance count = particle count. The vertex shader reads buf.pos /
   * buf.aux / buf.flag straight as storage buffers (zero CPU readback),
   * applies the world->clip transform from a small RenderParams uniform,
   * and sizes the quad from the per-type particle diameter scaled by the
   * particle's density (mirrors the CPU drawLiquidsWebGL pointSize). The
   * fragment is the same soft round disc (1 - dot(uv,uv)) the CPU GL
   * fragment shader draws, with the water colour lerped base->foam by
   * aeration and oil flat — premultiplied-alpha output.
   *
   * RenderParams (32 bytes, 8 f32 lanes): camX, camY, dpws (= dpr*
   * worldScale), canvasW, canvasH, sizeBaseWater, sizeBaseOil, _pad.
   * dpws / sizeBase* are CPU-computed so the shader stays a pure mul-add.
   * -------------------------------------------------------------------- */
  // Optional host visual outline. The standalone fluid demo has square
  // obstacles and keeps its existing tile clipping when no mask is supplied.
  var WGSL_TERRAIN_RENDER = /* wgsl */ `
@group(1) @binding(0) var terrainRenderTex : texture_2d<f32>;
@group(1) @binding(1) var terrainRenderSampler : sampler;
@group(1) @binding(2) var<uniform> terrainRenderRect : vec4<f32>;
fn terrainRenderData(wp : vec2<f32>) -> vec2<f32> {
  if (terrainRenderRect.z <= 0.0) { return vec2<f32>(0.0); }
  let uv = (wp - terrainRenderRect.xy) * terrainRenderRect.zw;
  return textureSampleLevel(terrainRenderTex, terrainRenderSampler, uv, 0.0).rg;
}
fn terrainRenderOpen(wp : vec2<f32>) -> f32 {
  return 1.0 - terrainRenderData(wp).r;
}
`;

  var WGSL_RENDER = /* wgsl */ `
struct RenderParams {
  camX          : f32,   // camera world x
  camY          : f32,   // camera world y
  dpws          : f32,   // dpr * worldScale — world px -> device px
  canvasW       : f32,   // render canvas width  in device px
  canvasH       : f32,   // render canvas height in device px
  sizeBaseWater : f32,   // water point DIAMETER base in device px
  sizeBaseOil   : f32,   // oil   point DIAMETER base in device px
  _pad          : f32,
  // Live-tunable fluid colours (v14.25) — the 8 scalars above fill exactly
  // 32 bytes, so this first vec4 lands naturally 16-byte aligned. Fed every
  // frame from the CPU LIQUID_* render vars; no shader recompile on change.
  waterColor    : vec4<f32>,   // rgb = water colour, a = water alpha
  waterFoam     : vec4<f32>,   // rgb = foam colour, a = snow daylight
  oilColor      : vec4<f32>,   // rgb = oil colour,   a = oil alpha
};
@group(0) @binding(0) var<uniform> rp : RenderParams;

// Same palette as liquidCatalog in 071. Pigment follows actual particles.
fn mineralRGB(material : u32) -> vec3<f32> {
  if (material == 5u) { return mix(vec3<f32>(0.86, 0.86, 0.845), vec3<f32>(0.98, 0.975, 0.955), rp.waterFoam.a); }
  if (material == 2u) { return vec3<f32>(0.57, 0.79, 0.68); }
  if (material == 3u) { return vec3<f32>(0.87, 0.61, 0.30); }
  if (material == 4u) { return vec3<f32>(0.68, 0.53, 0.80); }
  return rp.waterColor.rgb;
}

@group(0) @binding(1) var<storage, read> pos  : array<vec4<f32>>;
@group(0) @binding(2) var<storage, read> aux  : array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> flag : array<u32>;

// Density scale constant — mirrors the CPU LIQUID_INV_DENSITY render const.
// The fluid colours/alphas are NOT baked here any more; they flow live
// through RenderParams (rp.waterColor / rp.waterFoam / rp.oilColor).
const INV_DENSITY    : f32 = ${LIQUID_INV_DENSITY};

struct VOut {
  @builtin(position) pos   : vec4<f32>,
  @location(0)       uv    : vec2<f32>,   // [-1,1] quad-local
  @location(1)       color : vec4<f32>,   // straight (un-premultiplied) rgba
};

// Unit quad — two triangles, corners in [-1,1]. vid in [0,6).
fn quadCorner(vid : u32) -> vec2<f32> {
  var c = vec2<f32>(-1.0, -1.0);
  if (vid == 1u) { c = vec2<f32>( 1.0, -1.0); }
  else if (vid == 2u) { c = vec2<f32>(-1.0,  1.0); }
  else if (vid == 3u) { c = vec2<f32>(-1.0,  1.0); }
  else if (vid == 4u) { c = vec2<f32>( 1.0, -1.0); }
  else if (vid == 5u) { c = vec2<f32>( 1.0,  1.0); }
  return c;
}

@vertex
fn vs(@builtin(vertex_index)   vid : u32,
      @builtin(instance_index) iid : u32) -> VOut {
  var out : VOut;
  let fl = flag[iid];
  // flag bitpack: type[0:1,6] origin[2:3] sleeping[4] frozen[5] rest[8:23].
  // Frozen particles are off-screen / not drawn — collapse their quad to
  // a degenerate point so the rasterizer discards it (matches the CPU
  // renderer skipping frozen particles in drawLiquidsWebGL).
  let frozen = (fl >> 5u) & 1u;
  if (frozen != 0u) {
    out.pos   = vec4<f32>(0.0, 0.0, 0.0, 1.0);
    out.uv    = vec2<f32>(0.0, 0.0);
    out.color = vec4<f32>(0.0, 0.0, 0.0, 0.0);
    return out;
  }

  let p = pos[iid];
  // Density scale — exactly the CPU drawLiquidsWebGL d factor: density *
  // INV_DENSITY + 0.5, clamped to <= 1.5.
  let density = aux[iid].x;
  var d = density * INV_DENSITY + 0.5;
  d = min(d, 1.5);

  let isOil = ((fl & 3u) | ((fl >> 4u) & 4u)) == 1u;
  let sizeBase = select(rp.sizeBaseWater, rp.sizeBaseOil, isOil);
  // pointSize is the DIAMETER in device px; floor at 1.15 like the CPU.
  var pointSize = sizeBase * d;
  if (((fl & 3u) | ((fl >> 4u) & 4u)) == 5u) { pointSize = f32(${LIQUID_SNOW_DIAMETER}) * rp.dpws; }
  pointSize = max(pointSize, 1.15);
  let halfPx = pointSize * 0.5;

  // World -> device-px screen position (== CPU (px - camX) * dpws).
  let scrX = (p.x - rp.camX) * rp.dpws;
  let scrY = (p.y - rp.camY) * rp.dpws;
  let corner = quadCorner(vid);
  let devX = scrX + corner.x * halfPx;
  let devY = scrY + corner.y * halfPx;
  // Device px -> clip space [-1,1]; y flipped (device y grows downward).
  let clipX = devX / (rp.canvasW * 0.5) - 1.0;
  let clipY = 1.0 - devY / (rp.canvasH * 0.5);
  out.pos = vec4<f32>(clipX, clipY, 0.0, 1.0);
  out.uv  = corner;

  // Colour — water lerps base->foam by aeration; oil is flat. Colours come
  // live from the RenderParams uniform (v14.25) so a recolour needs no
  // shader recompile.
  if (isOil) {
    out.color = vec4<f32>(rp.oilColor.rgb, rp.oilColor.a);
  } else {
    let a = clamp(aux[iid].y, 0.0, 1.0);
    let material = ((fl & 3u) | ((fl >> 4u) & 4u));
    let base = mineralRGB(material);
    let foam = select(rp.waterFoam.rgb, mix(base, vec3<f32>(0.93, 0.91, 0.82), 0.35), material >= 2u);
    out.color = vec4<f32>(mix(base, foam, a), rp.waterColor.a);
    if (material == 5u) {
      out.color = vec4<f32>(select(base,vec3f(.84,.64,.39),((fl>>2u)&3u)==2u),1.);
    }
  }
  return out;
}

@fragment
fn fs(in : VOut) -> @location(0) vec4<f32> {
  // Soft round disc — the exact CPU GL fragment: a = clamp(1 - r^2, 0, 1).
  let aDisc = clamp(1.0 - dot(in.uv, in.uv), 0.0, 1.0);
  if (aDisc <= 0.0) { discard; }
  let wp = vec2<f32>(rp.camX, rp.camY) + in.pos.xy / max(rp.dpws, 0.001);
  let alpha = in.color.a * aDisc * terrainRenderOpen(wp);
  // Premultiplied-alpha output (the context is configured premultiplied).
  return vec4<f32>(in.color.rgb * alpha, alpha);
}
`;

  /* ---- Stage 7b — surface-render shaders (v24.113) --------------------
   * Two passes replace the visible per-particle discs when
   * LIQUID_SURFACE_RENDER is on:
   *   FIELD — the same instanced splat geometry as the legacy renderer
   *     (radius scaled by rp.surf.z) accumulating ADDITIVELY into an
   *     offscreen rgba16float density field: R = water weight, G = water
   *     aeration-weighted, B = oil weight.
   *   COMPOSITE — a fullscreen triangle thresholds the field
   *     (smoothstep around rp.surf.x, half-width rp.surf.y) and tints it
   *     with the live fluid colours; oil composites over water. The
   *     smoothstep edge doubles as anti-aliasing, so the water reads as
   *     one continuous body with a clean surface line instead of a pile
   *     of balls, and per-particle micro-motion mostly disappears.
   * -------------------------------------------------------------------- */
  var WGSL_SURFACE_COMMON = /* wgsl */ `
struct RenderParams {
  camX          : f32,
  camY          : f32,
  dpws          : f32,
  canvasW       : f32,
  canvasH       : f32,
  sizeBaseWater : f32,
  sizeBaseOil   : f32,
  _pad          : f32,
  waterColor    : vec4<f32>,
  waterFoam     : vec4<f32>,
  oilColor      : vec4<f32>,
  surf          : vec4<f32>,   // x = threshold, y = softness, z = splat radius scale, w = creek film
  bathTint      : vec4<f32>,   // v25.57 bath: rgb = hot-water tint, w = strength (0 = off)
  bridge        : vec4<f32>,   // x = contact strength, y = tap px, z = droplet stretch, w = free-space bridge
  reconstruction : vec4<f32>, // x = reconstruct water from current positions
  sandColor     : vec4<f32>,   // opt-in mineral grains, a = enabled
  goldColor     : vec4<f32>,
  blackSandColor : vec4<f32>, // optional third mineral pigment, origin 2
  lampAxis : vec4f,            // world position, unit direction
  lampBeam : vec4f,            // strength (zero for other hosts), reach, immersion
  lampStops : array<vec4f,16>, // first solid face on each of the 64 light rays
  cabBasis : vec4f,            // world offset to local coordinates at the hinge
  rose : vec4f,  // rose xy, pulse timer, strength of the reflection (0 = none captured)
  rig : vec4f,   // rig world xy, immersion, speed
  history : vec4f, // previous camera xy, device scale, elapsed seconds (0 means reset)
  wave0 : vec4f, // world xy, age, strength
  wave1 : vec4f,
  picture : vec4f, // where litScene sits: device px offset, and its scale over this frame's
  snowTool : vec4f, // cutter centre, radius, ram half-width
};
@group(0) @binding(0) var<uniform> rp : RenderParams;

// Same palette as liquidCatalog in 071. Pigment follows actual particles.
fn mineralRGB(material : u32) -> vec3<f32> {
  if (material == 5u) { return mix(vec3<f32>(0.86, 0.86, 0.845), vec3<f32>(0.98, 0.975, 0.955), rp.waterFoam.a); }
  if (material == 2u) { return vec3<f32>(0.57, 0.79, 0.68); }
  if (material == 3u) { return vec3<f32>(0.87, 0.61, 0.30); }
  if (material == 4u) { return vec3<f32>(0.68, 0.53, 0.80); }
  return rp.waterColor.rgb;
}

// Mine brine joins the same thin surface as fresh water. Leave hosts
// without a creek datum and the bath's thermal palette alone.
fn mineFilm() -> bool {
  return rp.surf.w > 0.5 && rp.reconstruction.y > 0.;
}

fn hasFilm(material:u32) -> bool {
  return (material == 0u && rp.surf.w > 0.5) || (material == 2u && mineFilm());
}

// Snow and water are composited above the world canvas. Share its shadow
// distances rather than casting a second set of rays or reading pixels back.
fn workLampAt(wp:vec2f) -> f32 {
  let p = wp - rp.lampAxis.xy;
  let axis = rp.lampAxis.zw;
  let u = dot(p,axis);
  if (rp.lampBeam.x <= 0. || u <= 0. || u >= rp.lampBeam.y) { return 0.; }
  let slope = dot(p, vec2f(-axis.y,axis.x)) / u;
  if (abs(slope) >= 1.) { return 0.; }
  let beam = (slope + 1.) * 31.5;
  let a = min(62u,u32(beam));
  let b = a + 1u;
  let depth = vec2f(rp.lampStops[a/4u][a%4u],rp.lampStops[b/4u][b%4u]);
  let visible = smoothstep(vec2f(-2.),vec2f(1.),depth-u);
  let width = .97 - (.31 - .28 * rp.lampBeam.z) * smoothstep(5.,29.,u);
  let cone = 1. - smoothstep(0.,width,abs(slope));
  let falloff = 1. - smoothstep(0.,rp.lampBeam.y,length(p));
  return rp.lampBeam.x * cone * falloff * mix(visible.x,visible.y,beam-f32(a));
}

// Foreground material over the painted miner. Keep the same edge as
// grains leave the bulk pass and become individual drops. No sampling
// outside the occupied field, so the mask cannot create wet pixels.
// xy = water and grain transmission, z = lamp halo, w = wet metal rim.
fn minerCover(wp:vec2f) -> vec4f {
  let d = wp - rp.lampAxis.xy;
  if (rp.lampBeam.x <= 0. || any(abs(d) > vec2f(32.))) { return vec4f(0.); }
  // The inverse cab basis follows banking, suspension, recoil and facing.
  // Fit the cupola and the two shoulders in 210-player's 22x26 space.
  // Feather inwards only. The stack, cutter and exposed shoes stay wet.
  let local = vec2f(dot(d,rp.cabBasis.xy),dot(d,rp.cabBasis.zw));
  let p = local + vec2f(19.,11.3);
  let back = min(0.,p.x-13.2);
  let nose = max(0.,p.x-13.5);
  let roof = max(max(14.45-.89*p.x,4.9+.09*back*back),
                 min(4.9+.214*nose*nose,8.45+.88*(p.x-17.5)));
  let side = min(p.x-4.9+.30*(p.y-10.), 19.78-p.x-.107*(p.y-10.2));
  let sill = min(19.8,min(16.08+.57*p.x,17.65+.42*(19.-p.x)));
  let depth = min(side,min(p.y-roof,sill-p.y));
  let metal = smoothstep(-.22,.52,depth);
  // The central rollers remain visible at all three belt sizes, even
  // with the cab fully compressed. The lower links run through the bed.
  let tread = max(abs(p-vec2f(10.85,20.9))-vec2f(4.75,.55),vec2f(0.));
  let wheels = 1.-smoothstep(.32,1.68,length(tread));
  let visor = 1.-smoothstep(.52,1.1,length(p-vec2f(clamp(p.x,9.,14.3),8.25)));
  let axis = vec2f(dot(rp.lampAxis.zw,rp.cabBasis.xy),dot(rp.lampAxis.zw,rp.cabBasis.zw));
  let aim = axis/max(length(axis),.001);
  let at = vec2f(dot(local,aim),dot(local,vec2f(-aim.y,aim.x)));
  let hood = 1.-smoothstep(.75,1.32,length(max(abs(at)-vec2f(1.1,1.15),vec2f(0.))));
  let lens = length(at-vec2f(.95,0.));
  let glass = max(visor,1.-smoothstep(.93,1.43,lens));
  let body = max(metal,max(.78*wheels,.86*hood));
  let halo = rp.lampBeam.x * (1.-smoothstep(1.,10.,lens));
  return vec4f(max(.74*body,.93*glass), max(.90*body,.97*glass), halo, 4.*metal*(1.-metal));
}

// Use the sprung cab frame from minerCover. Return the occlusion of
// skylight at the shoe and the visible fraction of the tool. These only
// modulate occupied snow pixels. The water mask is independent.
fn snowContact(wp:vec2f) -> vec2f {
  let d=wp-rp.lampAxis.xy;
  if(rp.lampBeam.x<=0. || any(abs(d)>vec2f(60.))){return vec2f(0.);}
  let p=vec2f(dot(d,rp.cabBasis.xy),dot(d,rp.cabBasis.zw))+vec2f(19.,11.3);
  let tread=length(max(abs(p-vec2f(11.,21.))-vec2f(7.,1.55),vec2f(0.)));
  let shadow=1.-smoothstep(2.,10.,tread);
  let stack=length(p-vec2f(4.,clamp(p.y,1.2,9.5)));
  var show=max(.53*(1.-smoothstep(.6,2.55,tread)),.64*(1.-smoothstep(.6,1.6,stack)));
  if(rp.snowTool.z>0.){
    let delta=rp.snowTool.xy-rp.lampAxis.xy;
    let arm=vec2f(dot(delta,rp.cabBasis.xy),dot(delta,rp.cabBasis.zw))+vec2f(1.2,-3.9);
    let v=p-vec2f(17.8,15.2);
    let ram=length(v-arm*clamp(dot(v,arm)/max(.01,dot(arm,arm)),0.,1.));
    let head=length(wp-rp.snowTool.xy)/rp.snowTool.z;
    show=max(show,max(.88*(1.-smoothstep(.53,1.04,head)),
                     .83*(1.-smoothstep(.56,1.35,ram/rp.snowTool.w))));
  }
  return vec2f(shadow,show);
}

fn waterSurfaceSoftness() -> f32 {
  let softness = max(rp.surf.y, 0.001);
  // A single parcel has peak weight 1. Even soft appearance presets must
  // keep it below the body threshold, so it stays a compact droplet.
  if (rp.reconstruction.x > 0.5) {
    return min(softness, max(0.001, rp.surf.x - 1.01));
  }
  return softness;
}

`;

  var WGSL_SURFACE_FIELD = /* wgsl */ `
@group(0) @binding(1) var<storage, read> pos  : array<vec4<f32>>;
@group(0) @binding(2) var<storage, read> aux  : array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> flag : array<u32>;
// v24.179 — NEIGHBOUR-COUNT SIZE GATE. The size below is driven by density,
// but a jet-stranded SINGLE particle reads a high density while being utterly
// alone, so it draws as a fat disc that never shrinks (the owner's "giant
// single-particle circles"). Density lies about isolation; the real signal is
// how many actual water particles are nearby. The count-sort grid already has
// per-cell particle counts, so gate the splat size by the 3x3 cell count: a
// lone particle (count ~1) shrinks to a speck, the body interior (count ~36)
// is untouched. Reads the grid's GridParams (origin/dims) + cellCount; both are
// fresh from this frame's buildGrid. Off-grid keeps full size.
struct GParams { c0:u32, gridW:u32, gridH:u32, originX:u32, originY:u32, c5:u32, c6:u32, c7:u32 };
@group(0) @binding(4) var<uniform> gpc : GParams;
@group(0) @binding(5) var<storage, read> cellCnt : array<u32>;
// POSITION_SUPPORT_BINDING
const NB_CELL : f32 = ${LIQUID_CELL_DEFAULT};
const NB_FULL : f32 = 12.0;   // 3x3 neighbour count for full size; below this the splat shrinks (body interior ~36)

const INV_DENSITY : f32 = ${LIQUID_INV_DENSITY};

struct VOut {
  @builtin(position) pos    : vec4<f32>,
  @location(0)       uv     : vec2<f32>,
  @location(1)       weight : vec3<f32>,   // x = water, y = water aeration, z = oil
  @location(2)       heat   : f32,         // v25.57 bath: temperature (0 when off)
  @location(3)       pigment : vec4<f32>,
  @location(4)       snow : f32,
  @location(5)       filmUV : vec2f,
};

// Four-vertex strip: the same two triangles, a third less vertex work.
fn quadCorner(vid : u32) -> vec2<f32> { return vec2<f32>(f32(vid & 1u), f32(vid >> 1u)) * 2.0 - 1.0; }

@vertex
fn vs(@builtin(vertex_index)   vid : u32,
      @builtin(instance_index) iid : u32) -> VOut {
  var out : VOut;
  let fl = flag[iid];
  let material = ((fl & 3u) | ((fl >> 4u) & 4u));
  out.filmUV = vec2f(2.);   // Outside the kernel for materials without a film.
  out.pigment = vec4<f32>(0.0);
  out.snow = 0.0;
  if (material >= 2u) {
    // Keep the mineral masses separate for reflections and for brine
    // shading, including on phones where scene capture can switch off.
    let masses=vec3f(vec3u(material)==vec3u(2,3,4));
    out.pigment=vec4f(select(mineralRGB(material),masses,rp.rose.w>0. || mineFilm()),1.);
  }
  let frozen = (fl >> 5u) & 1u;
  if (frozen != 0u) {
    out.pos    = vec4<f32>(0.0, 0.0, 0.0, 1.0);
    out.uv     = vec2<f32>(0.0, 0.0);
    out.weight = vec3<f32>(0.0, 0.0, 0.0);
    out.heat   = 0.0;
    return out;
  }
  let p = pos[iid];
  if (material == 5u) {
    let c = quadCorner(vid);
    let xy = (p.xy - vec2<f32>(rp.camX, rp.camY)) * rp.dpws + c * (3.2 * rp.dpws);
    out.pos = vec4<f32>(xy.x / (rp.canvasW * 0.5) - 1.0, 1.0 - xy.y / (rp.canvasH * 0.5), 0.0, 1.0);
    out.uv = c; out.weight = vec3<f32>(0.0); out.heat = 0.0;
    let sand = rp.reconstruction.y > 0. && ((fl >> 2u) & 3u) == 2u;
    out.pigment = vec4<f32>(0.0); out.snow = select(0.34,0.0,rp.sandColor.a>0.5 || sand);
    return out;
  }
  // v24.155 — density-scaled size RESTORED (v24.154 removed it and the
  // lake interior went "static TV": the merged body field NEEDS the fat
  // overlapping splats to stay past threshold between particles). The
  // actual stray bug was STALENESS: a sleeping particle skips the
  // pressure pass, so a stray that once slept dense kept its interior
  // size forever — clamp SLEEPERS to nominal instead. Inside a body the
  // merged field dwarfs per-splat size, so lakes are unchanged. (v26.65:
  // stranded residue no longer evaporates, water is conserved; a stray
  // rests as a nominal-size bead under the per-cell calm brake and
  // renders through the droplet pass.)
  let density = aux[iid].x;
  let dn = density * INV_DENSITY;
  // v24.163 — SIZE BY ISOLATION (aggressive). The splat size that merges
  // the body is the same size that makes a lone SPLASH particle a fat disc;
  // the only honest cure is to size each particle by how densely surrounded
  // it is. Body (dn>=1, at/above rest density) keeps the full 1.5 so the
  // merged surface is unchanged (no static-TV — that came from shrinking the
  // BODY, not the strays). Below rest density it now falls off as dn^3
  // (was the gentler dn^2): a surface/splash particle at 0.7 density goes
  // from a ~2px-radius blob to a speck (0.7^3*1.5 = 0.51 vs the old 0.84),
  // so as a particle separates from the body and its density drops, it
  // shrinks toward a droplet within a frame instead of poking out fat.
  let dnc = clamp(dn, 0.0, 1.0);
  var d = select(1.5 * dnc * dnc * dnc, 1.5, dn >= 1.0);
  // Opt-in volume rendering uses equal kernels for equal native parcels.
  // The existing neighbour-count gate still keeps isolated drops small.
  if (rp._pad > 0.5 && material == 0u) { d = 1.5; }
  let sleepBit = (fl >> 4u) & 1u;
  if (sleepBit != 0u) { d = min(d, 1.0); }
  let isOil = ((fl & 3u) | ((fl >> 4u) & 4u)) == 1u;
  // Reconstruct equal water parcels with a compact, fixed kernel. Summed
  // position support determines the surface, rather than pressure density
  // (which falls at walls) or the simulation grid (sometimes grain-only).
  // One kernel peaks at 1, below the surface threshold: detached particles
  // stay in the droplet pass, and empty gaps wider than the kernel stay dry.
  let positionSurface = rp.reconstruction.x > 0.5 && !isOil;
  if (positionSurface) { d = 1.5; }
  // v24.179 — gate the size by REAL neighbour count (water only; oil keeps its
  // own look). The density-based size above says a jet-stranded single particle
  // is full size; counting its actual neighbours (the 3x3 grid cell-count)
  // sizes it down to a speck instead, while the body interior (~36) is
  // unaffected. The 1-cell in-bounds margin keeps the 3x3 fetch safe; off-grid
  // keeps full size.
  if (!isOil && !positionSurface) {
    // v24.180 — look up the cell at the PRE-STEP position (aux.zw), NOT the
    // post-move render position (p.xy). The grid cell counts were built from
    // the pre-step positions (buildGrid runs before g2p moves the particle),
    // so a FAST particle whose render position is >1 cell from where it was
    // counted would read an empty cell (nb 0) and slip through the gate at full
    // size — exactly the jet-flung giants. The slow body barely moves, so this
    // was invisible in the harness. aux.zw is the pre-step world pos g2p stashed.
    let gpx = aux[iid].z;
    let gpy = aux[iid].w;
    let cgx = i32(floor(gpx / NB_CELL)) - bitcast<i32>(gpc.originX);
    let cgy = i32(floor(gpy / NB_CELL)) - bitcast<i32>(gpc.originY);
    let gw = i32(gpc.gridW);
    let gh = i32(gpc.gridH);
    if (cgx >= 1 && cgy >= 1 && cgx < gw - 1 && cgy < gh - 1) {
      var nb : u32 = 0u;
      for (var ddy = -1; ddy <= 1; ddy = ddy + 1) {
        let rowb = (cgy + ddy) * gw + cgx;
        nb = nb + cellCnt[u32(rowb - 1)] + cellCnt[u32(rowb)] + cellCnt[u32(rowb + 1)];
      }
      // Looked up at the grid-build position, a real particle always counts its
      // own cell, so nb >= 1; nb 0 means a truly stale grid (boot) — keep full.
      // Preserve the fine particle footprint as water leaves a body. A
      // neighbour-count size floor merged loose groups into coarse sheets.
      if (nb >= 1u) { d = d * clamp(f32(nb) / NB_FULL, 0.0, 1.0); }
    }
  }
  let sizeBase = select(rp.sizeBaseWater, rp.sizeBaseOil, isOil);
  var pointSize = sizeBase * d * rp.surf.z;
  if (positionSurface) {
    // Bounded in world units, independently of colour/particle-size presets.
    var radius = 2.581875;
    // POSITION_SUPPORT_RADIUS
    pointSize = 2.0 * radius * rp.dpws;
  }
  pointSize = max(pointSize, 0.8);   // v24.158 — was 1.15; let very-sparse strays be specks (body is far above this)
  let halfPx = pointSize * 0.5;
  let scrX = (p.x - rp.camX) * rp.dpws;
  let scrY = (p.y - rp.camY) * rp.dpws;
  let corner = quadCorner(vid);
  let spd = length(p.zw);
  var offset = corner * halfPx;
  out.uv = corner;
  if (hasFilm(material)) {
    // A compact second kernel follows the current velocity even when
    // pressure support collapses. Neighbours overlap along the stream,
    // then pinch apart into individual drops. Keep the pool kernel round.
    // For fresh water the squared falloff leaves a small drop. Limit
    // the extra reach to 11 ms of travel, capped even for a pump jet.
    // The hose fans brine out sideways. Use a broader, softer footprint
    // across the arc and less stretch so single drops stay compact.
    let salt = material == 2u;
    let loose = smoothstep(.12, .65, 1. - dnc);
    let radius = select(1.78, mix(3.4, 5.8, loose), salt);
    let across = max(radius * rp.dpws, 1.8);
    let streak = select(min(3.4, spd * .011), min(2.35, spd * .009), salt);
    let along = across + streak * rp.dpws * rp.bridge.z;
    let dir = select(vec2f(1.,0.), p.zw / max(spd, 0.01), spd > 0.01);
    let span = corner * max(vec2f(halfPx), vec2f(across, along));
    offset = vec2f(dir.y, -dir.x) * span.x + dir * span.y;
    out.uv = span / halfPx;
    out.filmUV = span / vec2f(across, along);
  }
  let devX = scrX + offset.x;
  let devY = scrY + offset.y;
  out.pos = vec4<f32>(devX / (rp.canvasW * 0.5) - 1.0,
                      1.0 - devY / (rp.canvasH * 0.5), 0.0, 1.0);
  let aer = clamp(aux[iid].y, 0.0, 1.0);
  // v24.153 — foam needs MOTION: weight aeration by current speed so
  // clusters wedged in block corners (micro-jittering at ~10 px/s, which
  // regenerates aeration forever) can never glow; real churn at 50-300
  // px/s foams fully. Kills the owner's "white around corners of blocks"
  // at the source — static water is always the base colour.
  let aerW = aer * clamp((spd - 12.0) / 68.0, 0.0, 1.0);
  if (isOil) {
    out.weight = vec3<f32>(0.0, 0.0, 1.0);
    out.heat   = 0.0;
  } else {
    out.weight = vec3<f32>(1.0, aerW, 0.0);
    // v25.57 bath: temperature from flag bits 24:31 (0 = ambient / bath off).
    out.heat   = f32((fl >> 24u) & 0xffu) / 127.5;
  }
  return out;
}

struct FieldOut {
  @location(0) density : vec4<f32>,
  @location(1) pigment : vec4<f32>,
  @location(2) snow : f32,
};
@fragment
fn fs(in : VOut) -> FieldOut {
  let w = clamp(1.0 - dot(in.uv, in.uv), 0.0, 1.0);
  // The bath and the creek never share a view. In the creek the spare
  // temperature channel holds thin water without another texture or pass.
  var extra = in.heat * w;
  if (rp.surf.w > 0.5) {
    let core = max(0., 1. - dot(in.filmUV, in.filmUV));
    extra = core * core;
    if (mineFilm() && in.pigment.r > .5) {
      // The broad part alone peaks below the .17 visibility threshold.
      // Only overlapping samples make a sheet. Keep a compact core for
      // a detached drop so a single parcel can't draw a large disc.
      let core4 = extra * extra;
      let core8 = core4 * core4;
      extra = .158 * extra + .56 * core8 * core8;
    }
  }
  if (w <= 0.0 && extra <= 0.0) { discard; }
  var out : FieldOut;
  out.density = vec4<f32>(in.weight * w, extra);
  out.pigment = in.pigment * w;
  // In this view RGB already sums to mineral mass. Track how much of
  // the film is brine, even beyond the much smaller pressure kernel.
  if (mineFilm()) { out.pigment.a = extra * in.pigment.r; }
  out.snow = in.snow * w * w;
  return out;
}
`;

  // A compact water-only support field precedes adaptive reconstruction.
  // Sparse parcels retain the compact kernel. Only parcels surrounded by
  // locally dense water gain the wider support needed to cover sampling
  // gaps in moving pools and pipes. Neither pass reads pressure or grain
  // neighbour counts, and neither modifies simulation buffers.
  var WGSL_SURFACE_SUPPORT = WGSL_SURFACE_FIELD.slice(0, WGSL_SURFACE_FIELD.indexOf('struct FieldOut')) + /* wgsl */ `
@fragment
fn fs(in : VOut) -> @location(0) f32 {
  return in.weight.x * clamp(1.0 - dot(in.uv, in.uv), 0.0, 1.0);
}
`;
  var WGSL_SURFACE_RECONSTRUCT = WGSL_SURFACE_FIELD
    .replace('// POSITION_SUPPORT_BINDING', '@group(0) @binding(6) var positionSupport : texture_2d<f32>;')
    .replace('// POSITION_SUPPORT_RADIUS', /* wgsl */ `
    let at = clamp(vec2<i32>((p.xy - vec2<f32>(rp.camX, rp.camY)) * rp.dpws),
                   vec2<i32>(0), vec2<i32>(textureDimensions(positionSupport)) - vec2<i32>(1));
    let support = textureLoad(positionSupport, at, 0).r;
    radius = mix(radius, 3.6, smoothstep(3.0, 5.5, support));`);

  // Resolved gas interfaces have their own current positions and radii.
  // Cut these out after both body and droplet drawing, including bubbles
  // smaller than the reconstruction footprint. No coarse air labels or
  // delayed CPU snapshots are used as a substitute for a real interface.
  var WGSL_SURFACE_AIR_MASK = /* wgsl */ `
@group(0) @binding(1) var<storage, read> bubblePos : array<vec4<f32>>;
@group(0) @binding(2) var<storage, read> bubbleMaterial : array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> bubbleLedger : array<i32>;
struct AirOut { @builtin(position) pos : vec4<f32>, @location(0) uv : vec2<f32> };
@vertex
fn vs(@builtin(vertex_index) vid : u32, @builtin(instance_index) iid : u32) -> AirOut {
  var out : AirOut;
  out.pos = vec4<f32>(0.0, 0.0, 0.0, 1.0); out.uv = vec2<f32>(0.0);
  if (iid >= u32(max(0, bubbleLedger[4]))) { return out; }
  let m = bubbleMaterial[iid];
  if (m.z <= 0.5 || m.z >= 1.5 || m.y <= 0.0) { return out; }
  var c = vec2<f32>(-1.0, -1.0);
  if (vid == 1u || vid == 4u) { c = vec2<f32>(1.0, -1.0); }
  else if (vid == 2u || vid == 3u) { c = vec2<f32>(-1.0, 1.0); }
  else if (vid == 5u) { c = vec2<f32>(1.0, 1.0); }
  let xy = (bubblePos[iid].xy - vec2<f32>(rp.camX, rp.camY) + c * m.y) * rp.dpws;
  out.pos = vec4<f32>(xy.x / (rp.canvasW * 0.5) - 1.0, 1.0 - xy.y / (rp.canvasH * 0.5), 0.0, 1.0);
  out.uv = c; return out;
}
@fragment
fn fs(in : AirOut) -> @location(0) vec4<f32> {
  let dist = length(in.uv);
  let edge = max(fwidth(dist), 0.001);
  return vec4<f32>(0.0, 0.0, 0.0, 1.0 - smoothstep(1.0 - edge, 1.0, dist));
}
`;

  /* ---- Surface tiles (v29.11.0) --------------------------------------
   * The composite and the lake passes covered the whole canvas although water
   * is usually a small part of it. Empty pixels still paid for the terrain
   * lookups and contact searches before they were discarded. Mark the 32 px
   * tiles this frame's splats can affect, then visit only those.
   *
   * A pixel can borrow water from up to 12 world px away (rounded cutaways);
   * tiles grow by that plus the widest splat, so skipped pixels are exactly
   * the ones that were discarded. One flake peaks at 0.34 and snow appears at
   * 0.58, so a tile needs two overlapping flakes before it can show any.
   *
   * tiles[0 .. n)  frames since the tile could show anything, 0 = now
   * tiles[n .. 2n) the same, counted only while the lake passes run. Their
   *                textures alternate between two frames, so a tile is still
   *                visited twice after its water leaves, to write zeros. */
  var SURFACE_TILE = 32;
  var WGSL_SURFACE_TILES = /* wgsl */ `
@group(0) @binding(1) var<storage, read> pos : array<vec4<f32>>;
@group(0) @binding(2) var<storage, read> flag : array<u32>;
@group(0) @binding(3) var<storage, read_write> marks : array<atomic<u32>>;
@group(0) @binding(4) var<storage, read_write> tiles : array<u32>;
// Tiles across and down including a border of \`reach\` tiles, reach, particles.
@group(0) @binding(5) var<uniform> span : vec4<u32>;
fn tileIndex(tile : vec2<i32>) -> i32 {
  let t = tile + vec2<i32>(i32(span.z));
  if (any(t < vec2<i32>(0)) || t.x >= i32(span.x) || t.y >= i32(span.y)) { return -1; }
  return t.y * i32(span.x) + t.x;
}
@compute @workgroup_size(256)
fn mark(@builtin(global_invocation_id) id : vec3<u32>) {
  let i = id.x;
  if (i >= span.w) { return; }
  let fl = flag[i];
  if ((fl & 32u) != 0u) { return; }
  let at = (pos[i].xy - vec2<f32>(rp.camX, rp.camY)) * rp.dpws;
  if (!all(abs(at) < vec2<f32>(1e6))) { return; }
  if (((fl & 3u) | ((fl >> 4u) & 4u)) == 5u) {
    let r = vec2<f32>(3.2 * rp.dpws + 1.0);
    let lo = vec2<i32>(floor((at - r) / ${SURFACE_TILE}.0)); let hi = vec2<i32>(floor((at + r) / ${SURFACE_TILE}.0));
    for (var y = lo.y; y <= hi.y; y = y + 1) { for (var x = lo.x; x <= hi.x; x = x + 1) {
      let t = tileIndex(vec2<i32>(x, y));
      if (t >= 0) { atomicAdd(&marks[u32(t) * 2u + 1u], 1u); }
    } }
    return;
  }
  let t = tileIndex(vec2<i32>(floor(at / ${SURFACE_TILE}.0)));
  if (t >= 0) { atomicStore(&marks[u32(t) * 2u], 1u); }
}
@compute @workgroup_size(256)
fn grow(@builtin(global_invocation_id) id : vec3<u32>) {
  let t = id.x; let n = span.x * span.y;
  if (t >= n) { return; }
  let at = vec2<i32>(i32(t % span.x), i32(t / span.x)); let k = i32(span.z);
  var live = atomicLoad(&marks[t * 2u + 1u]) >= 2u;
  for (var y = max(0, at.y - k); y <= min(i32(span.y) - 1, at.y + k); y = y + 1) {
    for (var x = max(0, at.x - k); x <= min(i32(span.x) - 1, at.x + k); x = x + 1) {
      if (atomicLoad(&marks[u32(y * i32(span.x) + x) * 2u]) != 0u) { live = true; }
    }
  }
  tiles[t] = select(min(tiles[t] + 1u, 3u), 0u, live);
  if (rp.rose.w > 0.0) { tiles[t + n] = select(min(tiles[t + n] + 1u, 3u), 0u, live); }
}
@compute @workgroup_size(256)
fn reset(@builtin(global_invocation_id) id : vec3<u32>) {
  if (id.x < span.x * span.y * 2u) { atomicStore(&marks[id.x], 0u); }
}
`;
  // Readers. Lake passes skip tiles whose stored shape is already empty.
  var WGSL_SURFACE_TILE_LAKE = /* wgsl */ `
@group(1) @binding(0) var<storage, read> tiles : array<u32>;
@group(1) @binding(1) var<uniform> span : vec4<u32>;
fn tileAsleep(tile : vec2<u32>) -> bool {
  return tiles[span.x * span.y + (tile.y + span.z) * span.x + tile.x + span.z] > 2u;
}
`;
  var WGSL_SURFACE_TILE_QUADS = /* wgsl */ `
@group(3) @binding(0) var<storage, read> tiles : array<u32>;
@group(3) @binding(1) var<uniform> span : vec4<u32>;
@vertex
fn vsTiles(@builtin(vertex_index) vid : u32, @builtin(instance_index) iid : u32) -> VOut {
  var out : VOut;
  let across = span.x - 2u * span.z;
  let tile = vec2<u32>(iid % across, iid / across);
  if (tiles[(tile.y + span.z) * span.x + tile.x + span.z] != 0u) { out.pos = vec4<f32>(-2.0, -2.0, 0.0, 1.0); return out; }
  let xy = vec2<f32>(tile + vec2<u32>(vid & 1u, vid >> 1u)) * ${SURFACE_TILE}.0;
  out.pos = vec4<f32>(xy.x / rp.canvasW * 2.0 - 1.0, 1.0 - xy.y / rp.canvasH * 2.0, 0.0, 1.0);
  return out;
}
`;

  // Each column can have many separate pools. Find the first air above
  // every connected run, including underneath a shelf or a falling drop.
  // A thread handles 16 consecutive half-resolution rows. Only a run
  // already in progress at the top of that slab needs a backward walk.
  var WGSL_WATERLINES = /* wgsl */ `
@group(0) @binding(1) var densityTex: texture_2d<f32>;
@group(0) @binding(2) var lines: texture_storage_2d<r32float,write>;

@group(0) @binding(3) var mineralTex: texture_2d<f32>;
fn mass(x:i32, y:i32) -> f32 {
  let q=vec2i(x,y);
  let bulk=textureLoad(densityTex,q,0).r;
  if(bulk<=0.){return bulk;}
  // Oil and snow are already separate. Remove the mineral masses
  // of nectar and lumen before fitting a water or brine surface.
  let minerals=textureLoad(mineralTex,q,0);
  return max(0.,bulk-minerals.g-minerals.b);
}
fn crossing(low:f32, high:f32, y:i32) -> f32 {
  // Interpolate the isovalue between two pixel centres. The wet sample
  // is at y, the dry one two rows up.
  let t=rp.surf.x;
  return f32(y)-1.5 + 2.*clamp((t-low)/max(high-low,.0001),0.,1.);
}
@compute @workgroup_size(8,8)
fn waterlines(@builtin(global_invocation_id) id:vec3u) {
  let size=textureDimensions(lines);
  let y0=id.y*16u;
  if(id.x>=size.x || y0>=size.y){return;}
  if(tileAsleep(vec2u(id.x/16u,id.y))){return;}
  let x=min(i32(id.x)*2+1,i32(rp.canvasW)-1);
  let t=rp.surf.x;
  var previous=0.;
  var line=0.;
  for(var j=y0;j<min(y0+16u,size.y);j++){
    let y=min(i32(j)*2+1,i32(rp.canvasH)-1);
    let value=mass(x,y);
    if(value<t){
      line=0.;
    }else if(j==y0){
      var wet=value;
      let first=max(2,y-i32(rp.dpws*216.));
      for(var k=y;k>=first;k-=2){
        let next=mass(x,k-2);
        if(next<t){line=crossing(next,wet,k); break;}
        wet=next;
      }
    }else if(previous<t){
      line=crossing(previous,value,y);
    }
    textureStore(lines,vec2i(i32(id.x),i32(j)),vec4f(line));
    previous=value;
  }
}
`;

  // Fit a tangent to each connected water surface, in world units.
  // Store the shape only. Scene colour, contact coverage and illumination
  // always come from this frame, even under a fast camera or a moving rig.
  var WGSL_LAKE_FIT = /* wgsl */ `
@group(0) @binding(1) var rawLine: texture_2d<f32>;
@group(0) @binding(2) var lastShape: texture_2d<f32>;
@group(0) @binding(3) var lastSampler: sampler;
@group(0) @binding(4) var nextShape: texture_storage_2d<rgba16float,write>;

fn fitWater(q:vec2i, size:vec2i) -> vec4f {
  let line=textureLoad(rawLine,q,0).r;
  if(line<=0.){return vec4f(0.);}
  let scale=rp.dpws;
  let pin=vec2f(q)*2.+1.5;
  // Test how much connected water supports this interface.
  let band=min(size.y-1,i32((line+10.*scale)*.5));
  var body=1.;
  if(abs(textureLoad(rawLine,vec2i(q.x,band),0).r-line)>.6){
    // A sheet of spray can span the screen and still be only a few
    // pixels thick. Measure the bottom of THIS run, never the one below
    // an air gap. The common deep-water path needs no additional taps.
    var wet=q.y;
    var dry=band;
    for(var k=0;k<5 && dry-wet>1;k++){
      let mid=(wet+dry)/2;
      if(abs(textureLoad(rawLine,vec2i(q.x,mid),0).r-line)<.6){wet=mid;}
      else{dry=mid;}
    }
    body=smoothstep(5.,10.,(f32(wet)*2.+2.5-line)/scale);
    if(body<=0.){return vec4f(0.);}
  }
  // At each depth use a broad patch of this pool, independent of the
  // height of the middle sample. A moving crest or a low air pocket by
  // the tracks must not displace or darken a whole strip down to the bed.
  let pitch=max(1.,1.26*scale);
  let rigPx=(rp.rig.xy-vec2f(rp.camX,rp.camY))*scale;
  var sum=vec2f(0.);
  var moments=vec3f(0.);
  var weight=0.;
  var coverage=0.;
  for(var i=-12;i<=12;i++){
    let col=q.x+i32(round(f32(i)*pitch));
    if(col<0||col>=size.x){continue;}
    let h=textureLoad(rawLine,vec2i(col,q.y),0).r;
    if(h<=0.){continue;}
    let dx=f32(col-q.x)*2./scale;
    let dy=(h-line)/scale;
    let range=1.-smoothstep(48.,82.,abs(dy));
    let footprint=exp2(-.0028*dx*dx)*range;
    // Count the wet area around a dive. Estimate the optical plane
    // from the shoulders of the wave, not the gap under the tread.
    let delta=(vec2f(f32(col)*2.+1.5,h)-rigPx)/scale;
    let nearCab=smoothstep(.01,.24,rp.rig.z)*(1.-smoothstep(12.,21.,abs(delta.x)))*(1.-smoothstep(15.,29.,abs(delta.y)));
    let w=footprint*(1.-.985*nearCab);
    weight+=w;
    coverage+=footprint;
    sum+=vec2f(dx,dy)*w;
    moments+=vec3f(dx*dx,dy*dy,dx*dy)*w;
  }
  if(coverage<1.4 || weight<.015){return vec4f(0.);}
  let mean=sum/weight;
  let cov=moments/weight-vec3f(mean*mean,mean.x*mean.y);
  let slope=cov.z/(cov.x+20.);
  let variance=max(0.,cov.y-slope*cov.z);
  let residual=mean.y-slope*mean.x;
  let rough=smoothstep(1.,11.,sqrt(variance));
  let width=smoothstep(1.6,5.4,coverage);
  let raw=(pin.y-line)/scale;
  let plane=raw-residual;
  let contact=1.-smoothstep(.4,9.,max(0.,raw));
  var depth=mix(plane,raw,contact);
  var tilt=slope;
  var strength=width*(1.-.30*rough)*(1.-.36*smoothstep(.22,.8,abs(slope)));
  var motion=rough;
  // Reproject the sample into last frame's camera, including zoom.
  // Half-floats hold depth below the surface instead of a large world Y.
  let previous=((vec2f(rp.camX,rp.camY)-rp.history.xy)+pin/scale)*rp.history.z;
  let uv=(previous-.5)/(vec2f(size)*2.);
  if(rp.history.w>0. && all(uv>vec2f(0.)) && all(uv<vec2f(1.))) {
    let old=textureSampleLevel(lastShape,lastSampler,uv,0.);
    let prior=old.xyz/max(.006,old.w);
    let delta=prior.x-depth;
    // Direct contact tracks the instantaneous rim. Below it, let a
    // receding crest change direction continuously, even if it moves
    // several pixels between frames. Reject jumps to another layer.
    let inner=smoothstep(1.,12.,min(raw,prior.x));
    let trust=smoothstep(.045,.53,old.w)*(1.-smoothstep(16.,38.,abs(delta)));
    let keep=exp(-rp.history.w*mix(27.,15.,inner))*trust;
    depth+=delta*keep*inner;
    tilt=mix(tilt,prior.y,keep);
    motion=max(rough,.49*smoothstep(.48,4.8,abs(delta))*trust);
    motion=mix(motion,prior.z,keep);
  }
  // Premultiply the geometry by confidence. Bilinear reconstruction
  // beside a dry edge cannot pull the height towards the screen origin.
  // A former pool must not lend its reflection to an airborne thread.
  return vec4f(depth,tilt,motion,1.)*min(strength,body);
}
@compute @workgroup_size(8,8)
fn fitSurface(@builtin(global_invocation_id) id:vec3u){
  let size=vec2i(textureDimensions(nextShape));
  let q=vec2i(id.xy);
  if(any(q>=size) || tileAsleep(id.xy/16u)){return;}
  textureStore(nextShape,q,fitWater(q,size));
}
`;

  // The near surface follows the rim. Deep rays see a much wider patch of
  // the same pool. Estimate the long wave at 1/8 resolution, after the
  // narrow fit has rejected spray. Store no colour and never use the broad
  // fit as coverage or to decide whether a light ray hits water.
  // Carry height, slope and bend with their rates at this resolution.
  var WGSL_LAKE_SWELL = /* wgsl */ `
@group(0) @binding(1) var nearShape: texture_2d<f32>;
@group(0) @binding(2) var linearShape: sampler;
@group(0) @binding(3) var swellOut: texture_storage_2d<rgba16float,write>;
@group(0) @binding(4) var lastWave: texture_2d<f32>;
@group(0) @binding(5) var lastRate: texture_2d<f32>;
@group(0) @binding(6) var rateOut: texture_storage_2d<rgba16float,write>;

fn smoothSwell(q:vec2i, pin:vec2f, measured:vec3f, valid:f32) {
  let dt=rp.history.w;
  var wave=measured;
  var rate=vec3f(0.);
  // Match the same point in the mine, including fractional camera pans
  // and zoom. Both depths are offsets from this point in world units.
  let previous=(vec2f(rp.camX,rp.camY)-rp.history.xy+pin/rp.dpws)*rp.history.z;
  let uv=previous/(8.*vec2f(textureDimensions(lastWave)));
  if(dt>0. && valid>.001 && all(uv>vec2f(0.)) && all(uv<vec2f(1.))){
    let old=textureSampleLevel(lastWave,linearShape,uv,0.);
    let speed=textureSampleLevel(lastRate,linearShape,uv,0.);
    let norm=max(.01,old.w);
    let prior=(old.xyz+vec3f(speed.w,0.,0.))/norm;
    let gap=prior-measured;
    // A larger jump here is a new pool or exposed shelf. A dry texel
    // already wrote zero confidence, so newly wetted cells start fresh.
    let trust=smoothstep(.12,.84,old.w)*smoothstep(.18,.91,valid)*
              (1.-smoothstep(28.,53.,abs(gap.x)));
    // Exact critically damped step for a constant measurement over dt.
    // The velocity can reverse smoothly through a crest. The plane
    // approaches a new level without ringing or storing any colour.
    let omega=18.; // About 0.22 seconds to cover 90% of a step.
    let decay=exp(-omega*dt);
    let v=speed.xyz/norm;
    let step=(v+omega*gap)*dt;
    wave=measured+(gap+step)*(decay*trust);
    rate=(v-omega*step)*(decay*trust);
  }
  // Carry the half-float rounding remainder. A settling wave can move
  // less than one representable depth step per frame on a fast display.
  let weighted=vec4f(wave,1.)*valid;
  let residual=weighted.x-quantizeToF16(weighted.x);
  textureStore(swellOut,q,weighted);
  textureStore(rateOut,q,vec4f(rate*valid,residual));
}

@compute @workgroup_size(8,8)
fn fitSwell(@builtin(global_invocation_id) id:vec3u) {
  let size=textureDimensions(swellOut);
  if(any(id.xy>=size) || tileAsleep(id.xy/4u)){return;}
  let q=vec2i(id.xy);
  let pin=vec2f(q)*8.+4.;
  let dims=vec2f(textureDimensions(nearShape))*2.;
  let scale=rp.dpws;
  let uv=(pin-.5)/dims;
  let center=textureSampleLevel(nearShape,linearShape,uv,0.);
  // A coarse texel can straddle the bank. Also test the two ends of
  // the cell before skipping an empty neighbourhood.
  let near=vec2f(3.,3.)/dims;
  if(center.w+textureSampleLevel(nearShape,linearShape,uv+near,0.).w+
              textureSampleLevel(nearShape,linearShape,uv-near,0.).w<.003){
    textureStore(swellOut,q,vec4f(0.));
    textureStore(rateOut,q,vec4f(0.));
    return;
  }
  var sum=vec2f(0.);
  var moments=vec3f(0.);
  var weight=0.;
  // Symmetric quadrature. Rising lips have a smaller projected area
  // than the water beneath them. Cap their leverage on the far plane.
  for(var i=-14;i<=14;i++){
    let dx=8.25*f32(i);
    let u=uv.x+dx*scale/dims.x;
    if(u<0. || u>1.){continue;}
    let a=exp2(-.000212*dx*dx);
    for(var j=-1;j<=1;j++){
      let dy=11.*f32(j);
      let v=uv.y+dy*scale/dims.y;
      if(v<0.||v>1.){continue;}
      let tap=textureSampleLevel(nearShape,linearShape,vec2f(u,v),0.);
      let h=tap.x/max(.01,tap.w)-dy;
      let falloff=select(.26,.48,j==0);
      let w=a*falloff*smoothstep(.035,.74,tap.w)*smoothstep(1.,13.,h+dy);
      weight+=w;
      sum+=vec2f(dx,h)*w;
      moments+=vec3f(dx*dx,h*h,dx*h)*w;
    }
  }
  let divisor=max(.01,weight);
  let avg=sum/divisor;
  let cov=moments/divisor-vec3f(avg*avg,avg.x*avg.y);
  let slope=cov.z/(cov.x+205.);
  let depth=avg.y-slope*avg.x;
  let bend=sqrt(max(0.,cov.y-slope*cov.z));
  let valid=smoothstep(.75,5.4,weight);
  smoothSwell(q,pin,vec3f(depth,-slope,bend),valid);
}
`;

  // Optical surface for the side view. Distances, wavelengths and blur
  // footprints below are in world pixels. The solver and the reflection
  // both use the same frame's particle splats and subpixel camera.
  var WGSL_LAKE_OPTICS = /* wgsl */ `
@group(2) @binding(0) var litScene: texture_2d<f32>;
@group(2) @binding(1) var surfaceY: texture_2d<f32>;
@group(2) @binding(2) var sceneSampler: sampler;
@group(2) @binding(3) var longWave: texture_2d<f32>;

fn surfaceShape(p:vec2f) -> vec4f {
  let q=(p-.5)/(vec2f(textureDimensions(surfaceY))*2.);
  let v=textureSampleLevel(surfaceY,sceneSampler,q,0.);
  return vec4f(v.xyz/max(.006,v.w),v.w);
}
fn sceneAt(p:vec2f) -> vec3f {
  let rgb=textureSampleLevel(litScene,sceneSampler,(p*rp.picture.z+rp.picture.xy)/vec2f(rp.canvasW,rp.canvasH),0.).rgb;
  return rgb*rgb;
}

// The visible plane is foreshortened. A circular wave on it looks
// elliptical from the rig. Two packets can cross without a reset.
fn wakeAt(event:vec4f, pos:vec2f, level:f32) -> vec3f {
  if(event.w<=0.){return vec3f(0.);}
  let delta=vec2f(pos.x-event.x,(pos.y-event.y)*2.36);
  let r=length(delta);
  let age=event.z;
  let path=r-122.*age;
  let tail=1.-smoothstep(.77,2.25,age);
  let env=exp2(-.00115*path*path)*smoothstep(0.,.13,age)*tail*event.w*
    (1.-smoothstep(26.,65.,abs(event.y-level-35.)))*inverseSqrt(1.+r*.015);
  // The steeper part disperses first. At distance the same ring
  // should roll slowly through the image as its shorter ripples fade.
  let ageK=smoothstep(.08,1.55,age);
  let phase=path*mix(.226,.154,ageK)-.00045*path*path;
  let wave=(sin(phase)+.125*(1.-ageK)*sin(phase*1.52+.6))*(1.-.41*ageK);
  return vec3f(delta/max(1.,r)*wave, pow(max(0.,cos(phase)),6.))*env;
}
// The terrain bitmap packs a filtered copy of the carved openings in
// blue, one texel per tile. March to the reflected source in half-tile
// steps so a thin roof still hides the room on the other side.
fn roofVisibility(receiver:vec2f, path:vec2f) -> f32 {
  let texel=terrainRenderRect.zw;
  let cell=select(32.,tp.worldTile,tp.worldTile>0.);
  let inset=.5*cell*texel;
  let start=(receiver-terrainRenderRect.xy)*texel;
  let ray=path*texel;
  let stride=.5*cell/max(1.,-path.y);
  var sight=1.;
  for(var i=1;i<=64;i++){
    let u=min(1.,f32(i)*stride);
    let coord=clamp(start+ray*u,inset,vec2f(1.)-inset)/cell;
    sight=min(sight,textureSampleLevel(terrainRenderTex,terrainRenderSampler,coord,0.).b);
    if(sight<=.28 || u>=1. || receiver.y+path.y*u<=rp.reconstruction.y){break;}
  }
  return smoothstep(.28,1.,sight);
}
// Average the premultiplied depth and its confidence together. On a
// shallow shelf, individual columns flicker between spray and pool.
fn poolPatch(p:vec2f,here:vec4f) -> vec4f {
  let dim=vec2f(textureDimensions(surfaceY));
  let at=(p-.5)/(2.*dim);
  let da=vec2f(1.48/dim.x,0.);
  let db=vec2f(3.4/dim.x,0.);
  let patchA=textureSampleLevel(surfaceY,sceneSampler,at-da,0.)+textureSampleLevel(surfaceY,sceneSampler,at+da,0.);
  let patchB=textureSampleLevel(surfaceY,sceneSampler,at-db,0.)+textureSampleLevel(surfaceY,sceneSampler,at+db,0.);
  return .22*here.w*vec4f(here.xyz,1.)+.26*patchA+.13*patchB;
}
fn reflectPool(p:vec2f, wp:vec2f, foam:f32, brine:f32, body:vec3f, bulk:f32, here:vec4f, nearFit:vec4f) -> vec3f {
  let silver=smoothstep(.12,.92,brine);
  let scale=rp.dpws;
  // Separate the optical depth from the elevation of individual fingers
  // of spray. Integrate the low-frequency fit across a footprint rather
  // than taking the centre of a single coarse cell near a breaking rim.
  let spanTex=1./vec2f(textureDimensions(longWave));
  let uv=p*spanTex*.125;
  let sx=vec2f(1.33*spanTex.x,0.);
  let sy=vec2f(0.,.64*spanTex.y);
  let top=textureSampleLevel(longWave,sceneSampler,uv-sy,0.);
  let base=textureSampleLevel(longWave,sceneSampler,uv+sy,0.);
  let flank=textureSampleLevel(longWave,sceneSampler,uv-sx,0.)+
            textureSampleLevel(longWave,sceneSampler,uv+sx,0.);
  var low=.26*textureSampleLevel(longWave,sceneSampler,uv,0.)+.22*flank+.15*(top+base);
  low.x+=.15*(top.w-base.w)*5.12/scale;
  let wideFit=low.xyz/max(.008,low.w);
  let available=smoothstep(.025,.65,low.w);
  let spread=smoothstep(1.,28.,max(here.x,wideFit.x))*available;
  let curl=smoothstep(1.,14.,wideFit.z)*available;
  // Reconstruct the short creases with a continuous horizontal filter.
  let contact=smoothstep(.04,.55,here.w)*(1.-smoothstep(.5,6.,here.x));
  let fine=mix(nearFit.xyz/max(.008,nearFit.w),here.xyz,contact);
  let nearDepth=max(0.,fine.x);
  // Short creases should turn the top of the reflection. At depth
  // let the larger wave carry it and limit a single crest's leverage.
  let delta=nearDepth-wideFit.x;
  let bounded=delta*inverseSqrt(1.+delta*delta*.023);
  let opticalDepth=wideFit.x+bounded*mix(.11,.035,curl);
  let d=clamp(mix(nearDepth,opticalDepth,spread),0.,216.);
  let slope=mix(fine.y,wideFit.y+.085*clamp(fine.y-wideFit.y,-.32,.32),spread);
  let support=bulk*mix(smoothstep(.035,.74,nearFit.w),1.,spread);
  let cabDelta=wp-rp.rig.xy;
  let level=p.y-d*scale;
  let reach=1.-smoothstep(145.,202.,d);
  let t=rp.reconstruction.z;
  let receiver=vec2f(wp.x,wp.y-d);
  let openSky=1.-smoothstep(8.,100.,receiver.y-rp.reconstruction.y);
  let x=wp.x-rp.reconstruction.w*.115*openSky;
  // Confine the short pressure wake to an ellipse around the cab.
  let speed=smoothstep(45.,280.,rp.rig.w);
  let radius=vec2f(24.+10.*speed,31.+13.*speed);
  let churn=smoothstep(.06,.36,rp.rig.z)*(1.-smoothstep(.36,1.,length(cabDelta/radius)));
  let agitation=saturate(smoothstep(.04,.46,abs(slope))*.49+mix(fine.z,curl,.74*spread)*.50+
    foam*.54+churn*.71);
  let rough=.34+.22*openSky+.63*agitation;
  let s=distance(receiver,rp.rose.xy)-(1.9-rp.rose.z)*212.;
  let pulse=smoothstep(0.,.43,rp.rose.z)*exp(-s*s*.00069)*silver;
  let wake=wakeAt(rp.wave0,wp,receiver.y)+wakeAt(rp.wave1,wp,receiver.y);
  // Sub-pixel capillary motion only redirects the source lookup.
  // An oblique pair keeps it from stretching a row of bright glass
  // across the pool. The measured normal carries the larger wave.
  let grain=vec2f(.090*x+.121*d-1.33*t, -.074*x+.091*d+.83*t);
  let facets=vec2f(sin(grain.x)+.44*sin(1.76*grain.y),cos(grain.y)+.39*sin(1.74*grain.x));
  let offset=facets*(.26+.51*openSky+1.28*agitation);
  let flash=sin(s*.125+d*.29)*pulse;
  // A recessed outdoor pool sees over the far bank. As the sightline
  // leaves the rim, lift it by the setback from the turf. A deep shaft
  // loses this correction before it reaches the next layer of rock.
  let bath=rp.reconstruction.y<0.;
  let setback=max(0.,receiver.y-rp.reconstruction.y);
  let bank=min(32.,setback)*openSky*smoothstep(.3,6.,d);
  // The ordinary hollows are shallow. Foreshorten the higher scenery
  // into their existing pools. Preserve the local slope by the rim.
  let glass=select(0.,1.,rp.rose.x>0.)*silver*
    (1.-smoothstep(110.,185.,abs(wp.x-rp.rose.x)))*
    (1.-smoothstep(52.,110.,abs(receiver.y-rp.rose.y-154.)));
  // An elevated pool only has the sky above it. Use a wider
  // reflection there so that the upper rays stay inside the frame.
  let pitch=mix(4.15,2.12+.75*smoothstep(0.,18.,setback),openSky);
  let ratio=select(mix(pitch,2.03,silver)+7.25*glass,4.9,bath);
  let len=d*mix(1.5,ratio,smoothstep(0.,11.,d))+bank+d*.00255*d;
  let strength=smoothstep(0.,16.,d);
  let tilt=clamp(slope,-.36,.36);
  let normal=normalize(vec2f(tilt*.3,-1.));
  let ray=reflect(vec2f(0.,1.),normal);
  let span=min(len,92.);
  // In the glass basin the distant panes converge toward the
  // window axis. Only backed-up brine near the window catches it.
  let glassRay=(wp.x-rp.rose.x)*.78*glass*smoothstep(24.,140.,len);
  let drift=(ray.x*span*.52+offset.x+1.36*flash+2.18*wake.x)*strength+glassRay;
  let lift=max(0.,len+(offset.y+2.04*flash+tilt*span*.23+2.68*wake.y)*strength);
  let src=vec2f(p.x+drift*scale,level-lift*scale);
  // The side-view projection compresses the vertical axis by over two.
  // Fade that edge over a proportionally wider range of source pixels.
  let edge=vec2f(min(src.x,rp.canvasW-src.x),src.y)/scale;
  let frame=smoothstep(vec2f(0.),vec2f(24.,56.),edge);
  var visibility=frame.x*frame.y*support*reach*(1.-churn);
  if(visibility>0. && terrainRenderRect.z>0. && !bath){
    // Ease the near bank out as the view opens onto the sky. Fresh water
    // in shadow loses contrast with depth. Brine keeps its bright mirror.
    if(setback>0.){
      let clear=roofVisibility(receiver,vec2f(drift,-lift));
      visibility*=mix(1.,clear,smoothstep(0.,16.,setback));
      visibility*=mix(exp2(-d*.056),1.,max(openSky,silver));
    }
  }else if(visibility>0.){
    // The bath and hosts without the carved contour use the collision map.
    for(var i=1;i<=10;i++){
      let u=f32(i)/10.;
      if(compositeTerrainSolid(receiver+vec2f(drift,-lift)*u)){
        visibility*=smoothstep(.81,1.,u);
        break;
      }
    }
  }
  // An elliptical footprint covers more of the source as wave motion
  // increases. The longer horizontal taps collect light on folded crests.
  let blur=scale*(.4+strength*(.29+rough*.97+len*.0027+1.15*(1.-support)));
  let width=vec2f(blur,tilt*.6*blur);
  let height=vec2f(.13*blur,blur*1.54);
  let core=sceneAt(src);
  let wide=sceneAt(src-width)+sceneAt(src+width);
  let tall=sceneAt(src-height)+sceneAt(src+height);
  let glints=sceneAt(src-width*3.4)+sceneAt(src+width*3.4);
  let sample=core*.36+wide*.17+tall*.12+glints*.03;
  let mirror=sqrt(max(vec3f(0.),sample));
  let luminance=dot(mirror,vec3f(.2126,.7152,.0722));
  let glimmer=smoothstep(.3,.88,luminance);
  let tint=mix(vec3f(.80,1.01,1.08),vec3f(1.04,1.016,1.08),silver);
  // Use the water's own scattering in shadows, with enough contrast
  // for a dark pine or a bright lantern to read against the sky.
  let image=mix(vec3f(luminance),mirror,1.13)*tint;
  let reflection=image+(.17*openSky*(1.-silver))*(1.-image)*body;
  let fog=1.-exp(-d*mix(.0084,.00215,silver));
  // Absorption and foam vary with depth and the measured break in
  // the surface. No painted bands pass through a still reflection.
  let steel=mix(vec3f(.073,.169,.282),vec3f(.034,.083,.157),smoothstep(0.,130.,d));
  let scatter=mix(vec3f(.14,.32,.49),mirror,.25);
  let soft=mix(steel,scatter,agitation*.48);
  // A dark rock face can fill the entire mirror in a low tunnel. Keep
  // the transmitted colour there, preserving bright reflections and
  // the Glass Cathedral's window.
  let shadow=select(0.,silver,mineFilm())*(1.-openSky)*(1.-glass)*(1.-smoothstep(.23,.66,luminance));
  let tunnel=mix(body,vec3f(.035,.16,.26),.61*smoothstep(1.,42.,d));
  let medium=mix(mix(body,mix(soft,vec3f(.63,.83,.98),foam*.51),silver),tunnel,shadow);
  let fresnel=.56+.14*pow(1.-smoothstep(0.,95.,d),2.);
  let reflectance=mix(fresnel+.40*glimmer,.98,silver);
  let clarity=(1.-smoothstep(.15,.88,foam)*.49)*(1.-.4*agitation);
  // A faint reflection of the lodge lights leaves the current warmth
  // and mineral treatment readable in the copper tub.
  let finish=select(mix(.32,1.,smoothstep(.2,5.,d)),.44,bath);
  let weight=visibility*min(1.,reflectance)*(1.-fog*.69)*clarity*finish*(1.-.73*shadow);
  var rgb=mix(medium,reflection,weight);
  // Keep the existing rim highlights and add light from this frame.
  let returnLight=max(vec3f(0.),glints-.72)*.067*glimmer;
  rgb+=returnLight*visibility*finish*(.48+.52*silver)+visibility*pulse*(1.-rgb)*(.042+.09*glimmer);
  return clamp(rgb,vec3f(0.),vec3f(1.));
}
`;

  var WGSL_SURFACE_COMPOSITE = /* wgsl */ `
@group(0) @binding(1) var fieldTex : texture_2d<f32>;
@group(0) @binding(5) var snowTex : texture_2d<f32>;
@group(0) @binding(4) var pigmentTex : texture_2d<f32>;
struct TerrainParams {
  c0:u32, gridW:u32, gridH:u32, originX:u32, originY:u32, c5:u32,
  stepDt:f32, invCell:f32,
  worldCols:f32, worldTile:f32, worldRows:f32, boreWords: u32,
  tileOrigC:u32, tileOrigR:u32, tileW:u32, tileH:u32,
  region:vec4<f32>,
};
@group(0) @binding(2) var<uniform> tp : TerrainParams;
@group(0) @binding(3) var<storage, read> compositeTerrainMask : array<u32>;

struct VOut {
  @builtin(position) pos : vec4<f32>,
};

fn compositeTerrainSolid(wp : vec2<f32>) -> bool {
  if (tp.worldTile <= 0.0) { return false; }
  let tc = i32(floor(wp.x / tp.worldTile)) - bitcast<i32>(tp.tileOrigC);
  let tr = i32(floor(wp.y / tp.worldTile)) - bitcast<i32>(tp.tileOrigR);
  if (tc < 0 || tr < 0 || tc >= i32(tp.tileW) || tr >= i32(tp.tileH)) { return false; }
  let idx = u32(tr) * tp.tileW + u32(tc);
  let word = compositeTerrainMask[idx >> 5u];
  return ((word >> (idx & 31u)) & 1u) != 0u && !boreOpen(idx, wp);
}
${terrainBoreWGSL('tp', 'compositeTerrainMask')}

@vertex
fn vs(@builtin(vertex_index) vid : u32) -> VOut {
  // Fullscreen triangle.
  var out : VOut;
  var p = vec2<f32>(-1.0, -1.0);
  if (vid == 1u) { p = vec2<f32>(3.0, -1.0); }
  else if (vid == 2u) { p = vec2<f32>(-1.0, 3.0); }
  out.pos = vec4<f32>(p, 0.0, 1.0);
  return out;
}

// v26.57: one gap-bridge tap. Samples the water field at px + off; when
// that point sits inside solid terrain the tap samples the REFLECTION
// (px - off) instead, a Neumann mirror that lets the field continue to
// the contact line so resting water visually touches its floor.
fn bridgeTap(px : vec2<f32>, off : vec2<f32>) -> f32 {
  var sp = px + off;
  let wpT = vec2<f32>(rp.camX + sp.x / max(rp.dpws, 0.001),
                      rp.camY + sp.y / max(rp.dpws, 0.001));
  if (compositeTerrainSolid(wpT)) { sp = px - off; }
  sp = clamp(sp, vec2<f32>(0.0, 0.0), vec2<f32>(rp.canvasW - 1.0, rp.canvasH - 1.0));
  return textureLoad(fieldTex, vec2<i32>(sp), 0).r;
}

// World-space clumps stay still when the camera follows the rig.
fn snowFleck(p:vec2f)->f32 {
  let cell=vec2u(vec2i(floor(p)));
  var h=(cell.x*73856093u)^(cell.y*19349663u);
  h=(h^(h>>13u))*1274126177u;
  return f32((h^(h>>16u))&65535u)/65535.;
}

// A single drop catches the same sky as the pool. Count its compact
// footprint only for light, never for bridging a gap to a wall.
fn creekMass(px : vec2i) -> f32 {
  let sample = textureLoad(fieldTex, px, 0);
  return max(sample.r, 2. * sample.a * rp.surf.w);
}

// Optical response of Nectar and Lumen in the mine. They are deliberately
// absent from the waterline fit used by lakes. Trace a short column in
// their own pigment instead, stopping at the first air gap. Distances are
// in world pixels. No extra target, trajectory, or change to coverage.
fn mineralBody(p:vec2f) -> f32 {
  let limit=vec2i(textureDimensions(pigmentTex))-1;
  let mass=textureLoad(pigmentTex,clamp(vec2i(p),vec2i(0),limit),0).gb;
  return mass.x+mass.y;
}
fn mineralSurface(p:vec2f, world:vec2f, lumen:f32, foam:f32, lamp:f32) -> vec3f {
  let scale=rp.dpws;
  let t=rp.surf.x;
  let ds=vec2f(max(1.,1.07*scale),0.);
  let around=vec4f(mineralBody(p-ds),mineralBody(p+ds),
                   mineralBody(p-ds.yx),mineralBody(p+ds.yx));
  let wet=smoothstep(vec4f(t*.49),vec4f(t*1.33),around);
  let n=vec2f(wet.x-wet.y,wet.w-wet.z);
  let cap=(1.-wet.z)*(.42+.58*wet.w);
  let side=1.-min(wet.x,wet.y);
  let rim=max(cap,.47*side);
  var lo=0.;
  var hi=1.5;
  for(var k=0;k<6;k++){
    if(mineralBody(p-vec2f(0.,hi*scale))<t*.83){break;}
    lo=hi; hi=hi*1.55+1.;
  }
  for(var k=0;k<3;k++){
    let mid=.5*(lo+hi);
    if(mineralBody(p-vec2f(0.,mid*scale))<t*.83){hi=mid;}else{lo=mid;}
  }
  let depth=.5*(lo+hi);
  let shallow=exp2(-.094*depth);
  // Crossed, gently shearing highlights. A breaking edge bends the
  // reflected light and shortens the streaks at an aerated surface.
  let clock=rp.reconstruction.z;
  let x=world.x;
  let y=world.y;
  let roll=sin(x*.094+y*.13-clock*.97)+.43*cos(x*.205-y*.17+clock*.63);
  let phase=y*.39+.38*sin(x*.21-clock*1.29)+1.4*roll+.54*clock;
  let curl=sin(phase)+.54*cos(.22*y-.124*x+1.28*clock+roll);
  let pearl=smoothstep(.27,1.53,curl);
  let thread=smoothstep(.71,.99,sin(phase+.83*roll)) * smoothstep(-.7,1.24,roll);
  let facet=smoothstep(-.86,1.13,roll+.56*sin(.51*x-clock*1.28)+.56*n.x);
  let dark=mix(vec3f(.68,.207,.019),vec3f(.259,.123,.59),lumen);
  let light=mix(vec3f(1.,.775,.128),vec3f(.756,.564,1.),lumen);
  let luster=mix(vec3f(1.,.94,.435),vec3f(.53,.962,1.),lumen);
  let lip=mix(vec3f(1.,.975,.776),vec3f(.963,.908,1.),lumen);
  var tint=mix(dark,light,.17+.75*shallow+.08*roll);
  let bend=sin(phase+.65*cos(.135*x+.17*y+clock*.39));
  let fold=smoothstep(.88,1.,bend)*smoothstep(.05,1.35,curl);
  tint=mix(tint,luster,(.065+.43*pearl+.22*thread+.23*fold)*(.71+.29*shallow));
  // Small pools of reflected light move with the crests. Keep their
  // centres narrow without introducing random frame-to-frame glitter.
  let crest=sin(.384*x+.2*y-clock+roll)*cos(phase*1.16+.61*roll);
  let fleck=smoothstep(.927,1.,crest)*(.11+.61*pearl+.27*foam);
  tint=mix(tint,lip,fleck);
  tint*=.84+.16*wet.w;
  // Use the same captured scene as the lake. Deep pigment absorbs
  // reflections quickly. The moving work lamp survives capture being off.
  if(rp.rose.w>0. && depth<28.) {
    let offset=vec2f(2.8*roll+3.*n.x,-3.35*depth+1.68*curl);
    let src=p+offset*scale;
    let lightIn=sceneAt(src);
    let weight=rp.rose.w*shallow*smoothstep(0.,12.,src.y)*(1.-smoothstep(14.,28.,depth));
    tint+=(1.-tint)*sqrt(lightIn)*weight*.55;
  }
  tint=mix(tint,lip,min(.99,rim*(.56+.43*facet)+.34*foam+.33*lamp));
  return saturate(tint);
}

@fragment
fn fs(in : VOut) -> @location(0) vec4<f32> {
  let wp = vec2<f32>(rp.camX, rp.camY) + in.pos.xy / max(rp.dpws, 0.001);
  let terrain = terrainRenderData(wp);
  let open = 1.0 - terrain.r;
  if (open <= 0.001) { discard; }
  var fieldPx = in.pos.xy;
  var f = textureLoad(fieldTex, vec2i(fieldPx), 0);
  let film = f.a * rp.surf.w;
  // Rounded cutaways can expose a few pixels inside a collision tile.
  // Continue the adjacent liquid field into just that visible sliver;
  // never add particles or transfer water across the physical wall.
  if (terrainRenderRect.z > 0.0 && compositeTerrainSolid(wp)) {
    let tile = tp.worldTile;
    let base = floor(wp / tile) * tile;
    var nearest = wp;
    var best = 1e9;
    for (var side = 0; side < 4; side = side + 1) {
      var step = vec2<f32>(-1.0, 0.0);
      if (side == 1) { step = vec2<f32>(1.0, 0.0); }
      if (side == 2) { step = vec2<f32>(0.0, -1.0); }
      if (side == 3) { step = vec2<f32>(0.0, 1.0); }
      let lo = base + step * tile;
      if (compositeTerrainSolid(lo + vec2<f32>(tile * 0.5))) { continue; }
      let sample = clamp(wp, lo + vec2<f32>(2.0), lo + vec2<f32>(tile - 2.0));
      let dist = dot(sample - wp, sample - wp);
      if (dist < best) { best = dist; nearest = sample; }
    }
    if (best < 144.0) {
      fieldPx = (nearest - vec2<f32>(rp.camX, rp.camY)) * rp.dpws;
      fieldPx = clamp(fieldPx, vec2<f32>(0.0), vec2<f32>(rp.canvasW - 1.0, rp.canvasH - 1.0));
      f = textureLoad(fieldTex, vec2i(fieldPx), 0);
    }
  }
  // Contour cutaways and contact seams borrow their body from another pixel.
  // Material pigment must follow the same sample and normalization mass.
  var pigmentPx = fieldPx;
  var pigmentMass = f.r;
  let t = rp.surf.x;
  let s = waterSurfaceSoftness();
  // v26.57 GAP BRIDGE + CONTACT WETTING (see the module const banner). The
  // edge test alone uses the boosted field; foam, body and heat keep
  // reading the raw field, so bridged pixels take plain water colour.
  // Only the near-threshold band pays the taps.
  var fw = f.r;
  if (rp.bridge.x > 0.0 && rp.bridge.w > 0.0 && fw > t * 0.08 && fw < t + s) {
    let r = max(rp.bridge.y, 1.0);
    let d = r * 0.7071;
    var nbMax = bridgeTap(in.pos.xy, vec2<f32>(r, 0.0));
    nbMax = max(nbMax, bridgeTap(in.pos.xy, vec2<f32>(-r, 0.0)));
    nbMax = max(nbMax, bridgeTap(in.pos.xy, vec2<f32>(0.0, r)));
    nbMax = max(nbMax, bridgeTap(in.pos.xy, vec2<f32>(0.0, -r)));
    nbMax = max(nbMax, bridgeTap(in.pos.xy, vec2<f32>(d, d)));
    nbMax = max(nbMax, bridgeTap(in.pos.xy, vec2<f32>(-d, d)));
    nbMax = max(nbMax, bridgeTap(in.pos.xy, vec2<f32>(d, -d)));
    nbMax = max(nbMax, bridgeTap(in.pos.xy, vec2<f32>(-d, -d)));
    let gate = smoothstep(t * 0.10, t * 0.55, fw);
    fw = fw + rp.bridge.x * rp.bridge.w * gate * nbMax;
  }
  var aWaterEdge = smoothstep(t - s, t + s, fw);
  let oilSoft = max(rp.surf.y, 0.001);
  let aOilEdge   = smoothstep(t - oilSoft, t + oilSoft, f.b);
  // Contact can have zero field after the collision ring separates the
  // outer particle row from a wall. Close the narrow wall/floor seam, but
  // never search upward toward a ceiling: that painted an adhesive film
  // above a receding free surface. The cached band limits work to the rim.
  // Each tap stays in the same open passage; a dry pocket or lone drop
  // cannot supply a body, and no field is carried through solid terrain.
  // Position support already reaches occupied contact layers. Borrowing
  // another row's field would paint over genuine pockets beside walls.
  if (rp.bridge.x > 0.0 && rp.reconstruction.x < 0.5 && terrain.g > 0.01 && aWaterEdge < 0.999) {
    let dirs = array<vec2<f32>, 5>(
      vec2<f32>(-1.0, 0.0), vec2<f32>(1.0, 0.0),
      vec2<f32>(0.0, 1.0),
      vec2<f32>(-0.7071, 0.7071), vec2<f32>(0.7071, 0.7071));
    for (var side = 0; side < 5; side = side + 1) {
      let dir = dirs[side];
      if (terrainRenderOpen(wp + dir * 6.0) > 0.5) { continue; }
      // Anchor the reach at the wall, not at each missing pixel. Otherwise
      // a wide air gap can acquire an isolated strip of water halfway
      // between the ceiling and the real free surface.
      var lo = 0.0;
      var hi = 6.0;
      for (var search = 0; search < 4; search = search + 1) {
        let mid = (lo + hi) * 0.5;
        if (terrainRenderOpen(wp + dir * mid) > 0.5) { lo = mid; }
        else { hi = mid; }
      }
      let wall = wp + dir * hi;
      for (var step = 1; step <= 3; step = step + 1) {
        let reach = select(3.5, 5.0, dir.y > 0.5);
        let depth = min(2.0 * f32(step), reach);
        if (depth <= hi) { continue; }
        let source = wall - dir * depth;
        if (terrainRenderOpen(source) < 0.5) { break; }
        if (terrainRenderOpen(mix(wp, source, 0.33)) < 0.5 ||
            terrainRenderOpen(mix(wp, source, 0.67)) < 0.5) { break; }
        let sp = (source - vec2<f32>(rp.camX, rp.camY)) * rp.dpws;
        if (sp.x < 0.0 || sp.y < 0.0 || sp.x >= rp.canvasW || sp.y >= rp.canvasH) { break; }
        let body = textureLoad(fieldTex, vec2<i32>(sp), 0).r;
        if (body >= t + s) {
          aWaterEdge = 1.0;
          pigmentPx = sp;
          pigmentMass = body;
        }
        if (aWaterEdge >= 0.999) { break; }
      }
      if (aWaterEdge >= 0.999) { break; }
    }
  }
  // v26.58 CONTACT INVARIANT (the owner's cup argument): the space between
  // a body of water and the floor directly under it can never be air,
  // because water surrounds it and nothing could have let air in. The
  // v26.57 mirror taps close the resting seam but gate on the pixel's own
  // field, so a hard jiggle that lifts the bottom particle row still
  // flashed a dark line: mid-gap pixels carry near-zero field and the
  // bridge never engaged. This clause skips the gate entirely: a pixel
  // with solid terrain just below and FULL BODY-STRENGTH field (>= the
  // visibility threshold) within three tap radii straight above renders
  // as water at that body's edge alpha. A lone droplet peaks near half
  // the threshold, so spray passing low over a floor cannot trigger it;
  // only a real body resting or jiggling above its floor does.
  if (rp.bridge.x > 0.0 && rp.reconstruction.x < 0.5 && aWaterEdge < 0.999) {
    let dpw = max(rp.dpws, 0.001);
    if (compositeTerrainSolid(vec2<f32>(wp.x, wp.y + 3.0 / dpw))) {
      let r = max(rp.bridge.y, 1.0);
      var pUp = clamp(in.pos.xy + vec2<f32>(0.0, -r),
                      vec2<f32>(0.0, 0.0), vec2<f32>(rp.canvasW - 1.0, rp.canvasH - 1.0));
      var fUp = textureLoad(fieldTex, vec2<i32>(pUp), 0).r;
      var pigmentUp = pUp;
      pUp = clamp(in.pos.xy + vec2<f32>(0.0, -2.0 * r),
                  vec2<f32>(0.0, 0.0), vec2<f32>(rp.canvasW - 1.0, rp.canvasH - 1.0));
      let fUp2 = textureLoad(fieldTex, vec2<i32>(pUp), 0).r;
      if (fUp2 > fUp) { fUp = fUp2; pigmentUp = pUp; }
      pUp = clamp(in.pos.xy + vec2<f32>(0.0, -3.0 * r),
                  vec2<f32>(0.0, 0.0), vec2<f32>(rp.canvasW - 1.0, rp.canvasH - 1.0));
      let fUp3 = textureLoad(fieldTex, vec2<i32>(pUp), 0).r;
      if (fUp3 > fUp) { fUp = fUp3; pigmentUp = pUp; }
      if (fUp >= t) {
        let contactAlpha = smoothstep(t - s, t + s, fUp);
        if (contactAlpha > aWaterEdge) {
          pigmentPx = pigmentUp;
          pigmentMass = fUp;
          aWaterEdge = contactAlpha;
        }
      }
    }
  }
  let snowMass = textureLoad(snowTex, vec2<i32>(in.pos.xy), 0).r;
  // Let the body separate over a broad density range. Grain detail stays
  // visible through this blend rather than vanishing before a pile forms.
  let snowAlpha = smoothstep(0.58, 1.25, snowMass);
  // Resolve the stream and pool as a single silhouette before lighting.
  // Only the body can extend into contact seams or rounded cutaways.
  let filmAlpha = smoothstep(.17, .71, film) * mix(.83, 1., smoothstep(.7, 2.4, film));
  aWaterEdge = max(aWaterEdge, filmAlpha);
  if (aWaterEdge <= 0.001 && aOilEdge <= 0.001 && snowAlpha <= 0.001) { discard; }
  // Hosts without a visual contour retain their square obstacle boundary.
  if (terrainRenderRect.z <= 0.0 && compositeTerrainSolid(wp)) { discard; }
  // Water tint: foam fraction from the aeration-weighted channel.
  // v24.150 — foam needs a real BODY behind it; v24.152 softened (0.6t to
  // 1.6t) now that foam is light BLUE, not white: turbulence tint shows in
  // wave crests and churn like the reference demo, while lone droplets
  // still read as plain water.
  let bodyK = smoothstep(t * 0.6, t * 1.6, f.r);
  let mineral = textureLoad(pigmentTex, vec2<i32>(pigmentPx), 0);
  let brine = saturate(mineral.r / max(.001,pigmentMass));
  let bulkSalt = select(0., brine, mineFilm());
  let filmSalt = select(0., saturate(mineral.a / max(.001,film)), mineFilm());
  let foam = clamp(f.g / max(f.r, 0.001), 0.0, 1.0) * bodyK;
  let lamp = workLampAt(wp);
  let miner = minerCover(wp);
  let halo = miner.z;
  var waterRGB = mix(rp.waterColor.rgb, rp.waterFoam.rgb, foam);
  var transparency=1.;
  if(rp.reconstruction.y!=0. && aWaterEdge>.001) {
    // Keep the glint local to the lip. Following each column to its
    // first gap made a tiny ripple or bubble stripe the entire pool.
    // The body instead has a smooth world-space wash, independent of
    // the particles above it. Only the immediate rim can brighten.
    let sunny=rp.waterFoam.a;
    let inBath = rp.reconstruction.y < 0.;
    let below=wp.y-rp.reconstruction.y;
    let outdoor=1.-smoothstep(48.,186.,below);
    let daylight=mix(.43,.29+.71*sunny,outdoor);
    let lip=vec2i(fieldPx-vec2f(0.,1.35*rp.dpws));
    let across=vec2i(max(1,i32(.92*rp.dpws)),0);
    let bound=vec2i(textureDimensions(fieldTex))-1;
    let center=creekMass(clamp(lip,vec2i(0),bound));
    let left=creekMass(clamp(lip-across,vec2i(0),bound));
    let right=creekMass(clamp(lip+across,vec2i(0),bound));
    var cap=1.-dot(smoothstep(vec3f(.47*t),vec3f(1.17*t),vec3f(left,center,right)),vec3f(.2,.6,.2));
    // A tall falling thread has very little water across it. Light its
    // exposed side and keep its colour shallow until it rejoins the pool.
    // In a breaking brine crest, pressure can collapse across a whole
    // column. Fade translucency with the continuous film instead.
    let support = mix(f.r, max(f.r, 1.85 * film), filmSalt);
    let thread = filmAlpha * (1. - smoothstep(1., 3., support));
    if (thread > 0.) {
      let side = vec2i(max(vec2f(0.), in.pos.xy - vec2f(1.1, .35) * rp.dpws));
      cap = max(cap, thread * .77 * (1. - smoothstep(.3, 1.6, creekMass(side))));
    }
    let body=mix(.53,.09+.81*smoothstep(19.,88.,below),outdoor);
    let deep=body*(1.-.84*max(thread,cap));
    let openWater=mix(vec3f(.09,.28,.47),vec3f(.13,.60,.68),daylight);
    let shade=vec3f(.045,.16,.31)+rp.waterColor.rgb*daylight*.28;
    let surface=mix(openWater,shade,deep);
    let clock=rp.reconstruction.z;
    let drift=rp.reconstruction.w;
    let crosswind=wp.x-drift*.135;
    let facets=sin(crosswind*.17-clock*1.4)+.68*sin(crosswind*.39+clock*2.2)+.52*sin(wp.x*.061+clock*.7);
    let mist = filmSalt * thread;
    let sparkle = mist * smoothstep(.28,.53,film) * (1.-smoothstep(.56,1.6,film));
    let facetLight = .27 + .52 * smoothstep(-.55,1.48,facets) * daylight;
    let reflection = .11*sparkle + cap*(facetLight + .18*max(filmSalt,bulkSalt)*cap);
    let glint=mix(vec3f(.54,.81,.96),vec3f(.93,1.,.92),sunny);
    let foamLight=mix(vec3f(.53,.82,.90),glint,.62);
    // Keep tumbling bubbles brightest on the breaking edge of a wave.
    let froth = foam * mix(1., .32 + .68 * cap, bulkSalt);
    waterRGB=mix(surface,foamLight,clamp(froth*1.62,0.,1.));
    waterRGB=mix(waterRGB,glint,reflection);
    // Preserve the moving headlamp and the view through the cab.
    let scatter = mix(vec3f(.98,.74,.37),vec3f(.29,.92,.86),rp.lampBeam.z);
    waterRGB += (1. - waterRGB) * scatter * lamp * (.20 + .46 * cap + .19 * foam + .24 * rp.lampBeam.z);
    transparency=(.84+.14*deep+.15*cap)*(1.-.24*mist);
    transparency *= 1. - miner.x;
    waterRGB += (1. - waterRGB) * scatter * .32 * halo;
    if (inBath) {
      // Two fixed lanterns above the copper. Broken highlights track the
      // local surface and thin falling edges, including the splash at entry.
      let treatment = floor(rp.reconstruction.w * 0.5);
      let warmth = rp.reconstruction.w - 2. * treatment;
      let x = wp.x + rp.reconstruction.y;
      let edge = vec2i(max(1, i32(2. * rp.dpws)), 0);
      let slope = clamp(creekMass(vec2i(fieldPx) - edge) - creekMass(vec2i(fieldPx) + edge), -1., 1.);
      let flicker = sin(1.9*clock + .26*x + wp.y*.23) + .47*sin(x*.57 - clock*2.3);
      let lampDist = abs(abs(x + 14.*slope + 5.*flicker) - 167.);
      let lantern = 1. - smoothstep(3., 53., lampDist);
      let sky = vec3f(.46, .98, .97) * (.86 + .14*sunny);
      let pool = mix(vec3f(.015,.33,.54), vec3f(.0,.56,.57), warmth);
      let scatterK = .74 * (1. - .86 * max(cap,thread));
      waterRGB = mix(sky, pool, scatterK);
      waterRGB += (.06 + .04*flicker) * vec3f(.13,.64,.69) * (1.-scatterK);
      if (treatment == 1.) {waterRGB = mix(waterRGB,vec3f(.19,.79,.86),.32);}
      if (treatment == 2.) {waterRGB = mix(vec3f(.97,.73,.24),vec3f(.51,.18,.045),scatterK);}
      if (treatment == 3.) {waterRGB = mix(vec3f(.82,.66,1.),vec3f(.29,.16,.62),scatterK);}
      let wave = sin(.063*x+1.9*clock+.11*wp.y) + .65*sin(.11*x-.21*wp.y+1.3*clock);
      let caustic = pow(max(0., .6*wave), 5.);
      waterRGB += vec3f(.085,.135,.125)*caustic + vec3f(.22,.14,.04)*lantern*(.34+.12*flicker);
      let sheen = cap * (.43 + .40*smoothstep(-.9, .9, flicker));
      waterRGB = mix(waterRGB, vec3f(.80, .98, 1.), min(1., sheen + 1.35*foam));
      waterRGB = mix(waterRGB, vec3f(1., .84, .45), lantern * (.75*cap + .07*thread));
      transparency = .79 + .16*scatterK + .14*cap;
    }
  }
  // Bath heat is the temperature-weighted sum divided by water mass.
  // Creek film uses the same channel and must never add a thermal tint.
  let heatN = select(clamp(f.a / max(f.r, 0.001), 0.0, 2.0), 0., rp.surf.w > 0.5);
  // v25.95: soft thermal ramp (1 - e^-kT). Temperature in the tub is nearly
  // bimodal, so a linear tint painted a hard border; the exponential gives
  // a wide warm halo around a hot core and the interface reads as a glow.
  let warmK = (1.0 - exp(-1.7 * heatN)) * rp.bathTint.w;
  let midRGB = mix(rp.waterColor.rgb, rp.bathTint.rgb, 0.45) * 1.08;
  waterRGB = mix(waterRGB, midRGB, clamp(warmK * 1.6, 0.0, 1.0));
  waterRGB = mix(waterRGB, rp.bathTint.rgb, clamp(warmK * warmK, 0.0, 1.0));
  var pigment = mineral;
  if (mineFilm()) {
    // Thin spray and the deep pool share one light response. Tint the
    // transmitted water instead of replacing its highlights with flat ink.
    let salt = mix(filmSalt, bulkSalt, smoothstep(.0, t, pigmentMass));
    let brineRGB = waterRGB * vec3f(.9,1.14,1.0) + vec3f(.0,.045,.018);
    waterRGB = mix(waterRGB,brineRGB,salt);
    pigment = vec4f(mineral.g*mineralRGB(3u)+mineral.b*mineralRGB(4u), mineral.g+mineral.b);
  } else if (rp.rose.w>0.) {
    let rgb=mineral.r*mineralRGB(2u)+mineral.g*mineralRGB(3u)+mineral.b*mineralRGB(4u);
    pigment=vec4f(rgb,mineral.a);
  }
  if (pigment.a > 0.001) {
    let pigmentFraction = clamp(pigment.a / max(pigmentMass, 0.001), 0.0, 1.0);
    var pigmentRGB = pigment.rgb / pigment.a;
    if (mineFilm()) {
      // In this branch pigment.a is exclusively the sum of types 3 and 4.
      pigmentRGB = mineralSurface(pigmentPx,wp,mineral.b/pigment.a,foam,lamp);
    }
    let pigmentFoam = mix(pigmentRGB, vec3<f32>(0.93, 0.91, 0.82), foam * 0.35);
    waterRGB = mix(waterRGB, pigmentFoam, pigmentFraction);
  }
  // Reflection affects colour only. Keep the live contact, spray, lamp
  // transparency and cutaway coverage exactly as in the ordinary draw.
  let waterShare=1.-saturate((mineral.g+mineral.b)/max(.001,pigmentMass));
  if(rp.rose.w>0. && aWaterEdge>.01 && f.r>t-s && waterShare>.001){
    let shape=surfaceShape(fieldPx);
    let nearFit=poolPatch(fieldPx,shape);
    let receiver=rp.rose.w*waterShare*smoothstep(.06,.48,nearFit.w);
    let bulk=smoothstep(t-s,t,f.r);
    if(receiver>0.){
      let glossy=reflectPool(fieldPx,wp,foam,brine,waterRGB,bulk,shape,nearFit);
      // Reintroduce only the light covered by the reflection. Airborne
      // water already has the lamp and needs no second application.
      let beamTint=mix(vec3f(1.,.81,.48),vec3f(.35,.83,.97),rp.lampBeam.z);
      let nearLight=lamp*(.12+.24*rp.lampBeam.z)+.25*halo;
      waterRGB=mix(waterRGB,mix(glossy,beamTint,min(.66,nearLight)),receiver);
    }
  }
  // A narrow catch light on immersed metal. Keep the actual pool tint
  // on the shoulders and let the headlight show through the spray.
  waterRGB = mix(waterRGB,vec3f(.52,.86,.91),.22*miner.w*rp.lampBeam.z);
  var outA = aWaterEdge * rp.waterColor.a * transparency;
  var outRGB = waterRGB * outA;
  // Oil composites over water.
  let oilA = aOilEdge * rp.oilColor.a;
  outRGB = outRGB * (1.0 - oilA) + rp.oilColor.rgb * oilA;
  outA   = outA   * (1.0 - oilA) + oilA;
  if (snowAlpha > 0.001) {
    let dims = vec2<i32>(textureDimensions(snowTex));
    let q = vec2<i32>(in.pos.xy);
    let radius = max(1, i32(rp.dpws * 1.5));
    let lo = vec2<i32>(0); let hi = dims - vec2<i32>(1);
    let l = textureLoad(snowTex, clamp(q - vec2<i32>(radius,0),lo,hi),0).r;
    let r = textureLoad(snowTex, clamp(q + vec2<i32>(radius,0),lo,hi),0).r;
    let u = textureLoad(snowTex, clamp(q - vec2<i32>(0,radius),lo,hi),0).r;
    let d = textureLoad(snowTex, clamp(q + vec2<i32>(0,radius),lo,hi),0).r;
    let normal = normalize(vec3<f32>(l-r,u-d,2.4));
    let diffuse = clamp(dot(normal,normalize(vec3<f32>(-0.45,-0.65,0.8))),0.0,1.0);
    let base = mineralRGB(5u);
    let buried = textureLoad(snowTex, clamp(q - vec2<i32>(0,3*radius),lo,hi),0).r;
    let contact = snowContact(wp);
    let rim = (1. - smoothstep(.32,1.35,buried))*(1.-contact.x);
    let white = min(vec3f(1.),base*vec3f(1.03,1.04,1.08));
    var shade = mix(base*vec3f(.64,.78,.93),white,.26*diffuse+.74*rim);
    // Only a surface open to air gets a pale cap. A grain gap under
    // the tracks is in shadow, even when the density above it is zero.
    if(rp.reconstruction.y>0. && wp.y>rp.reconstruction.y){
      let depth=smoothstep(0.,22.,wp.y-rp.reconstruction.y);
      let grain=snowFleck(wp*vec2f(1.,1.28));
      let crust=snowFleck(wp*vec2f(.23,.47)+vec2f(grain*.58,grain*.22));
      let facet=grain*.04+crust*.038-.038;
      let loose=1.-smoothstep(1.1,2.48,snowMass);
      let wall=max(terrainRenderData(wp+vec2f(-2.7,0.)).r,terrainRenderData(wp+vec2f(2.7,0.)).r);
      let foot=terrainRenderData(wp+vec2f(0.,2.7)).r;
      let packed=smoothstep(2.6,4.6,snowMass);
      let shadeK=.37+.25*diffuse+.12*loose-.16*packed-.18*wall-.14*foot-.31*contact.x;
      let ice=mix(base*vec3f(.45,.58,.78),white,clamp(shadeK,0.,1.))+facet;
      let cap=clamp(rim*(.54+.40*diffuse+.20*facet),0.,1.);
      shade=mix(shade,mix(ice,white,cap),depth);
    }
    let exposure = max(0.,dot(normal.xy,-rp.lampAxis.zw));
    let powder = mix(shade,vec3f(1.,.83,.52),max(.74 * halo, lamp * (.32 + .45 * exposure + .18 * rim)));
    let cover = snowAlpha * (1. - max(miner.y,contact.y));
    outRGB = outRGB * (1.0-cover) + powder * cover;
    outA = outA * (1.0-cover) + cover;
  }
  return vec4<f32>(outRGB, outA) * open;
}

// A second path for the rose and the moving work lamp. Cast a fan from
// each source. Each strip follows its first hit on a supported
// brine surface. Adjacent strips can cross, concentrating the return.
// No extra texture, readback, drawing of the world or feedback loop.
struct LightStrip {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
  @location(1) tint: vec3f,
  @location(2) intensity: f32
};
@vertex
fn returnVS(@builtin(vertex_index) id:u32, @builtin(instance_index) rayIndex:u32) -> LightStrip {
  var out:LightStrip;
  out.pos=vec4f(-2.,-2.,0.,1.);
  let lamp=rayIndex>=288u;
  let camera=vec2f(rp.camX,rp.camY);
  let emitter=(select(rp.rose.xy,rp.lampAxis.xy,lamp)-camera)*rp.dpws;
  var dir=vec2f((f32(rayIndex)-143.5)*.011,1.);
  if(lamp){
    let axis=rp.lampAxis.zw;
    dir=axis+vec2f(-axis.y,axis.x)*((f32(rayIndex)-335.5)/48.);
    if(dir.y<.08){return out;}
  }
  let size=vec2f(rp.canvasW,rp.canvasH);
  let ray=normalize(dir);
  let glass=emitter+ray*select(70.,1.,lamp)*rp.dpws;
  if(any(glass<vec2f(0.)) || any(glass>=size)){return out;}
  // First intersection. Reject ejected beads and air pockets by
  // asking for a continuous surface on both sides of the contact.
  var hit=vec2f(0.);
  for(var step=0;step<46;step++){
    let probe=emitter+dir*select(69.+5.*f32(step),2.+2.*f32(step),lamp)*rp.dpws;
    if(probe.y>=size.y){break;}
    if(any(probe<vec2f(0.)) || probe.x>=size.x){continue;}
    let field=surfaceShape(probe);
    if(field.w<.22 || field.x<-.45 || field.x>8.){continue;}
    let top=probe.y-field.x*rp.dpws;
    if(top<=emitter.y){return out;}
    hit=vec2f(emitter.x+(top-emitter.y)*dir.x/dir.y,top);
    break;
  }
  if(hit.y<=0. || hit.x<0. || hit.x>=size.x || hit.y+5.*rp.dpws>=size.y){return out;}
  let foot=hit+vec2f(0.,5.*rp.dpws);
  let minerals=textureLoad(pigmentTex,vec2i(foot),0);
  if(minerals.r<.4 || minerals.r<minerals.g+minerals.b){return out;}
  let contact=surfaceShape(foot);
  if(contact.w<.12){return out;}
  let x=hit.x/rp.dpws+rp.camX;
  let age=1.9-rp.rose.z;
  let travel=length(hit-emitter)/rp.dpws;
  let front=age*212.-travel;
  let pulse=select(smoothstep(0.,.27,rp.rose.z)*smoothstep(-14.,12.,front),0.,lamp);
  let wave=sin(.13*front)*exp(-.013*max(front,0.))*pulse;
  let time=rp.reconstruction.z;
  let point=camera+hit/rp.dpws;
  // A tap can be far in front of the window. Only turn its beam when
  // the ring reaches the ray's actual point of incidence on the brine.
  let ring=wakeAt(rp.wave0,point,point.y)+wakeAt(rp.wave1,point,point.y);
  let slope=clamp(contact.y,-.42,.42)+.032*sin(x*.104-time*1.24)+
      .012*sin(x*.243+time*1.87)+wave*.109+.151*ring.x;
  let bounce=reflect(ray,normalize(vec2f(slope,-1.)));
  if(bounce.y>-.12){return out;}
  let col=sqrt(sceneAt(glass)*.5+(sceneAt(glass-ray*5.*rp.dpws)+sceneAt(glass+ray*5.*rp.dpws))*.25);
  let bright=max(col.r,max(col.g,col.b));
  let chroma=max(vec3f(.055),col-(min(col.r,min(col.g,col.b))*.76));
  out.tint=normalize(chroma)*1.2;
  let energy=smoothstep(.2,.86,bright);
  let crest=saturate(ring.z+.52*abs(ring.x));
  var amp=.014+(.089+.186*pulse+.22*crest)*energy;
  var extent=72.+energy*68.+pulse*92.+crest*68.;
  if(lamp){
    // Reuse the 64 shadow stops of the headlight. Turning the cab,
    // mining the bank or dipping the lens changes the reflected fan.
    let beam=workLampAt(camera+hit/rp.dpws);
    if(beam<.012){return out;}
    out.tint=vec3f(1.,.81,.44);
    amp=beam*.21;
    extent=max(0.,rp.lampBeam.y-travel)*1.2;
  }
  // A ray intercepted by a pillar must not light the next room.
  for(var k=1;k<=12;k++){
    let distance=extent*f32(k)/12.;
    if(compositeTerrainSolid(point+bounce*distance)){
      extent=distance;
      break;
    }
  }
  // Trace both edges of the ray footprint. Narrow crossings light
  // overlapping dust more strongly without whitening the entire lake.
  let corners=array<vec2f,6>(vec2f(-1,0),vec2f(1,0),vec2f(1,1),vec2f(-1,0),vec2f(1,1),vec2f(-1,1));
  out.uv=corners[id];
  let width=2.65+out.uv.y*8.7;
  let offset=bounce*extent*out.uv.y+vec2f(-bounce.y,bounce.x)*out.uv.x*width;
  let xy=hit+offset*rp.dpws;
  out.intensity=amp*smoothstep(.13,.87,contact.w);
  out.pos=vec4f((xy/size*2.-1.)*vec2f(1.,-1.),0.,1.);
  return out;
}
@fragment
fn returnFS(in:LightStrip) -> @location(0) vec4f {
  let wp=vec2f(rp.camX,rp.camY)+in.pos.xy/rp.dpws;
  let off=abs(in.uv.x);
  let brush=(1.-smoothstep(.02,1.,off))*(1.-in.uv.y)*(1.-in.uv.y*.67);
  let open=terrainRenderOpen(wp)*smoothstep(11.,22.,length(wp-rp.rig.xy));
  let focus=1.-smoothstep(.0,.09,in.uv.y);
  let a=in.intensity*brush*open*(1.+focus*.54);
  return vec4f(in.tint*a,a);
}
`;

  /* ---- WGSL — DROPLET pass (v26.16) ----------------------------------
   * "It is dumb to render particles but not have them visible" (the
   * owner). The old pass guessed visibility from PRE-STEP neighbour count.
   * A fast sheet could count as supported, separate during G2P, then miss
   * the merged surface threshold while the droplet pass also culled it.
   * This pass now samples the ACTUAL post-render density field at each
   * particle centre. A particle whose centre is already covered by the
   * composite gets no extra draw; one in a thin sheet, spray, or isolation
   * gets a compact mark (~2 px wide, never density-scaled). The game keeps
   * velocity stretch up to 8 px; hosts can disable it per instance. The two
   * render paths are complementary by construction, without drawing dots
   * through the interior of a pool. Water only; the legacy disc renderer
   * already draws everything. gm water.DROPLETS.
   * ------------------------------------------------------------------ */
  var WGSL_SURFACE_DROPLETS = /* wgsl */ `
@group(0) @binding(1) var<storage, read> pos  : array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> flag : array<u32>;
@group(0) @binding(7) var snowTex : texture_2d<f32>;
@group(0) @binding(4) var fieldTex : texture_2d<f32>;
struct TerrainParams {
  c0:u32, gridW:u32, gridH:u32, originX:u32, originY:u32, c5:u32,
  stepDt:f32, invCell:f32,
  worldCols:f32, worldTile:f32, worldRows:f32, boreWords: u32,
  tileOrigC:u32, tileOrigR:u32, tileW:u32, tileH:u32,
  region:vec4<f32>,
};
@group(0) @binding(5) var<uniform> tp : TerrainParams;
@group(0) @binding(6) var<storage, read> dropTerrainMask : array<u32>;

struct VOut {
  @builtin(position) pos   : vec4<f32>,
  @location(0)       uv    : vec2<f32>,
  @location(1)       alpha : f32,
  @location(2)       world : vec2<f32>,
  @location(3)       color : vec3<f32>,
  @location(4) @interpolate(flat) drySnow : u32,
};

fn dropletTerrainSolid(wp : vec2<f32>) -> bool {
  if (tp.worldTile <= 0.0) { return false; }
  let tc = i32(floor(wp.x / tp.worldTile)) - bitcast<i32>(tp.tileOrigC);
  let tr = i32(floor(wp.y / tp.worldTile)) - bitcast<i32>(tp.tileOrigR);
  if (tc < 0 || tr < 0 || tc >= i32(tp.tileW) || tr >= i32(tp.tileH)) { return false; }
  let idx = u32(tr) * tp.tileW + u32(tc);
  let word = dropTerrainMask[idx >> 5u];
  return ((word >> (idx & 31u)) & 1u) != 0u && !boreOpen(idx, wp);
}
${terrainBoreWGSL('tp', 'dropTerrainMask')}

// Four-vertex strip: the same two triangles, a third less vertex work.
fn corner(vid : u32) -> vec2<f32> { return vec2<f32>(f32(vid & 1u), f32(vid >> 1u)) * 2.0 - 1.0; }

fn particleVertex(vid : u32, iid : u32, grainPass : bool) -> VOut {
  var out : VOut;
  out.pos = vec4<f32>(0.0, 0.0, 0.0, 1.0);
  out.uv  = vec2<f32>(0.0, 0.0);
  out.alpha = 0.0;
  out.drySnow = 0u;
  out.world = vec2<f32>(0.0, 0.0);
  let fl = flag[iid];
  let material = (fl & 3u) | ((fl >> 4u) & 4u);
  // Water and grains share geometry helpers, but never storage-order blending.
  // Paint grains last so overlapping soft water drops cannot wash out an edge.
  if ((material == 5u) != grainPass) { return out; }
  // Creek drops are already shaded with the pool in the field composite.
  if (hasFilm(material)) { return out; }
  out.color = mineralRGB(material);
  let frozen = (fl >> 5u) & 1u;
  let isOil  = ((fl & 3u) | ((fl >> 4u) & 4u)) == 1u;
  if (frozen != 0u || isOil) { return out; }
  let p = pos[iid];
  let scrX = (p.x - rp.camX) * rp.dpws;
  let scrY = (p.y - rp.camY) * rp.dpws;
  if (scrX < 0.0 || scrY < 0.0 || scrX >= rp.canvasW || scrY >= rp.canvasH) { return out; }
  if (((fl & 3u) | ((fl >> 4u) & 4u)) == 5u) {
    // Blend texel centres continuously as the flake or camera moves. A
    // nearest lookup made the entire grain's opacity jump at pixel edges.
    let sq = vec2<f32>(scrX,scrY) - vec2<f32>(0.5);
    let si = vec2<i32>(floor(sq));
    let sf = fract(sq);
    let slo = vec2<i32>(0);
    let shi = vec2<i32>(textureDimensions(snowTex)) - vec2<i32>(1);
    let s00 = textureLoad(snowTex,clamp(si,slo,shi),0).r;
    let s10 = textureLoad(snowTex,clamp(si+vec2<i32>(1,0),slo,shi),0).r;
    let s01 = textureLoad(snowTex,clamp(si+vec2<i32>(0,1),slo,shi),0).r;
    let s11 = textureLoad(snowTex,clamp(si+vec2<i32>(1,1),slo,shi),0).r;
    let mass = mix(mix(s00,s10,sf.x),mix(s01,s11,sf.x),sf.y);
    let sand = rp.reconstruction.y > 0. && ((fl >> 2u) & 3u) == 2u;
    var snowAlpha = select(1.0 - smoothstep(0.62,1.30,mass),1.0,rp.sandColor.a>0.5 || sand);
    // A smooth density surface hides the rolling grain motion. Let
    // moving, buried grains catch a little light in their normal pass.
    if(!sand && rp.reconstruction.y>0. && p.y>rp.reconstruction.y && snowAlpha<1.){
      let roll=smoothstep(12.,74.,length(p.zw));
      snowAlpha=max(snowAlpha,roll*.24);
    }
    if(sand){
      // Warm ochre in daylight, muted bronze after sunset. Modulate
      // the grit with world position so compaction and swaps stay quiet.
      let fleck = sin(p.x*1.51+p.y*2.18)*cos(p.y*1.09-p.x*.73);
      out.color = mix(vec3f(.52,.36,.23),vec3f(.87,.67,.40),rp.waterFoam.a)
        * (1.+.18*fleck);
    }
    if(rp.sandColor.a>0.5){out.color=select(rp.sandColor.rgb,rp.goldColor.rgb,((fl>>2u)&3u)==3u);}
    if(rp.blackSandColor.a>0.5 && ((fl>>2u)&3u)==2u){out.color=rp.blackSandColor.rgb;}
    // A grain inside the pile surface has zero alpha; under premultiplied
    // over its fragments would leave every pixel unchanged, so emit none.
    if (snowAlpha <= 0.0) { return out; }
    out.drySnow = select(1u,2u,sand);
    let c = corner(vid);
    let radius = select(f32(${LIQUID_SNOW_DIAMETER * 0.5}),1.04,sand) * rp.dpws;
    let crystal=select(.5,f32((fl>>8u)&255u)/255.,(fl&128u)!=0u);
    let speed=length(p.zw);
    let dir=select(vec2f(1.,0.),p.zw/max(1.,speed),speed>1.);
    let streak=min(1.65,speed*.0038);
    let off=(c*radius*(.57+.96*crystal)+dir*dot(c,dir)*streak*rp.dpws);
    out.pos = vec4<f32>((scrX + off.x) / (rp.canvasW * 0.5) - 1.0,
                        1.0 - (scrY + off.y) / (rp.canvasH * 0.5), 0.0, 1.0);
    out.uv = c;
    out.alpha = snowAlpha*select(1.,.48+.52*crystal,(fl&128u)!=0u);
    out.world = p.xy + off / max(rp.dpws, 0.001);
    // No index-based size/tint: a swap or sky-to-ground transfer must not pop.
    return out;
  }
  let dims = vec2<i32>(textureDimensions(fieldTex));
  let samplePx = clamp(vec2<i32>(floor(vec2<f32>(scrX, scrY) + 0.5)),
                       vec2<i32>(0), dims - vec2<i32>(1));
  let field = textureLoad(fieldTex, samplePx, 0);
  // v26.60: coverage must match what the composite PAINTS, which since
  // v26.57 is the bridged effective field, not the raw one. A calm
  // surface's top particle row sits in the half-covered band of the raw
  // field, so every such particle wore a persistent light foam-tinted
  // mark on top of already-painted body water (the owner's "light
  // colored smaller particles on calm ponds"). Same taps, same gate as
  // the composite bridge; strength 0 restores the raw test.
  var fCov = field.r;
  let tD = rp.surf.x;
  let sD = waterSurfaceSoftness();
  if (rp.bridge.x > 0.0 && rp.bridge.w > 0.0 && fCov > tD * 0.08 && fCov < tD + sD) {
    let rB = max(rp.bridge.y, 1.0);
    let dB = rB * 0.7071;
    var nbD = 0.0;
    var q = clamp(vec2<i32>(floor(vec2<f32>(scrX + rB, scrY) + 0.5)), vec2<i32>(0), dims - vec2<i32>(1));
    nbD = max(nbD, textureLoad(fieldTex, q, 0).r);
    q = clamp(vec2<i32>(floor(vec2<f32>(scrX - rB, scrY) + 0.5)), vec2<i32>(0), dims - vec2<i32>(1));
    nbD = max(nbD, textureLoad(fieldTex, q, 0).r);
    q = clamp(vec2<i32>(floor(vec2<f32>(scrX, scrY + rB) + 0.5)), vec2<i32>(0), dims - vec2<i32>(1));
    nbD = max(nbD, textureLoad(fieldTex, q, 0).r);
    q = clamp(vec2<i32>(floor(vec2<f32>(scrX, scrY - rB) + 0.5)), vec2<i32>(0), dims - vec2<i32>(1));
    nbD = max(nbD, textureLoad(fieldTex, q, 0).r);
    q = clamp(vec2<i32>(floor(vec2<f32>(scrX + dB, scrY + dB) + 0.5)), vec2<i32>(0), dims - vec2<i32>(1));
    nbD = max(nbD, textureLoad(fieldTex, q, 0).r);
    q = clamp(vec2<i32>(floor(vec2<f32>(scrX - dB, scrY + dB) + 0.5)), vec2<i32>(0), dims - vec2<i32>(1));
    nbD = max(nbD, textureLoad(fieldTex, q, 0).r);
    q = clamp(vec2<i32>(floor(vec2<f32>(scrX + dB, scrY - dB) + 0.5)), vec2<i32>(0), dims - vec2<i32>(1));
    nbD = max(nbD, textureLoad(fieldTex, q, 0).r);
    q = clamp(vec2<i32>(floor(vec2<f32>(scrX - dB, scrY - dB) + 0.5)), vec2<i32>(0), dims - vec2<i32>(1));
    nbD = max(nbD, textureLoad(fieldTex, q, 0).r);
    let gateD = smoothstep(tD * 0.10, tD * 0.55, fCov);
    fCov = fCov + rp.bridge.x * rp.bridge.w * gateD * nbD;
  }
  let surfaceA = smoothstep(tD - sD, tD + sD, fCov);
  // Fully exposed centres get a full drop. Fade through partially covered
  // film so the pass fills holes without stippling an already solid body.
  let a = 1.0 - smoothstep(0.25, 0.70, surfaceA);
  if (a <= 0.01) { return out; }
  // A host can keep fast drops compact instead of painting motion streaks.
  // This affects only the drawn footprint, never positions or velocities.
  let speed = length(p.zw);
  var along = vec2<f32>(0.0, 1.0);
  if (speed > 0.5) { along = p.zw / speed; }
  let across = vec2<f32>(-along.y, along.x);
  let widthPx = max(2.0 * rp.dpws, 2.2);
  let lengthWorld = 2.2 + 5.8 * clamp(speed / 240.0, 0.0, 1.0);
  let lengthPx = mix(widthPx, max(lengthWorld * rp.dpws, widthPx), rp.bridge.z);
  let halfW = widthPx * 0.5;
  let halfL = lengthPx * 0.5;
  let c = corner(vid);
  let devOff = across * c.x * halfW + along * c.y * halfL;
  out.pos = vec4<f32>((scrX + devOff.x) / (rp.canvasW * 0.5) - 1.0,
                      1.0 - (scrY + devOff.y) / (rp.canvasH * 0.5), 0.0, 1.0);
  out.uv = c;
  out.alpha = a * 0.92 * rp.waterColor.a;
  out.world = p.xy + devOff / max(rp.dpws, 0.001);
  return out;
}

@vertex
fn vs(@builtin(vertex_index) vid : u32,
      @builtin(instance_index) iid : u32) -> VOut {
  return particleVertex(vid, iid, false);
}

@vertex
fn vsGrains(@builtin(vertex_index) vid : u32,
            @builtin(instance_index) iid : u32) -> VOut {
  return particleVertex(vid, iid, true);
}

@fragment
fn fs(in : VOut) -> @location(0) vec4<f32> {
  if (terrainRenderRect.z <= 0.0 && dropletTerrainSolid(in.world)) { discard; }
  let r2 = dot(in.uv, in.uv);
  if (r2 >= 1.0) { discard; }
  let miner = minerCover(in.world);
  var visible = 1. - select(miner.x, miner.y, in.drySnow != 0u);
  if(in.drySnow==1u){visible=min(visible,1.-snowContact(in.world).y);}
  let a = smoothstep(0.0, 0.45, 1.0 - r2) * in.alpha * terrainRenderOpen(in.world) * visible;
  // A trace of foam tint keeps a two-pixel airborne drop legible against
  // dark terrain while preserving the base-water identity.
  let dropRGB = mix(in.color, rp.waterFoam.rgb, select(0.22, 0.0, in.drySnow != 0u));
  let facet = select(1.,1.-.15*in.uv.y-.055*in.uv.x-.09*r2,in.drySnow==2u);
  let glint = mix(dropRGB*facet,vec3f(1.,.87,.57),workLampAt(in.world) * .65);
  return vec4<f32>(glint * a, a);
}
`;

  /* ---- WGSL — PARTICLE PROOF dots (v24.160) --------------------------
   * Draws ONE small hard dot per particle at its true centre — no density
   * scaling, no metaball merge — coloured by a per-index hash, on top of
   * the normal water. The owner's diagnostic: a "giant particle" that is
   * really one particle shows a lone dot; one that is a merged cluster
   * shows a dense speckle of many differently-coloured dots filling the
   * circle. Reuses the render bind group (params/pos/aux/flag).
   * ------------------------------------------------------------------ */
  var WGSL_DBG_DOTS = WGSL_SURFACE_COMMON + /* wgsl */ `
@group(0) @binding(1) var<storage, read> dpos  : array<vec4<f32>>;
@group(0) @binding(2) var<storage, read> daux  : array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> dflag : array<u32>;

struct DOut {
  @builtin(position) pos : vec4<f32>,
  @location(0)       uv  : vec2<f32>,
  @location(1)       col : vec3<f32>,
};

fn dcorner(vid : u32) -> vec2<f32> {
  var c = vec2<f32>(-1.0, -1.0);
  if (vid == 1u) { c = vec2<f32>( 1.0, -1.0); }
  else if (vid == 2u) { c = vec2<f32>(-1.0,  1.0); }
  else if (vid == 3u) { c = vec2<f32>(-1.0,  1.0); }
  else if (vid == 4u) { c = vec2<f32>( 1.0, -1.0); }
  else if (vid == 5u) { c = vec2<f32>( 1.0,  1.0); }
  return c;
}

@vertex
fn vs(@builtin(vertex_index) vid : u32, @builtin(instance_index) iid : u32) -> DOut {
  var o : DOut;
  // v4.19: frozen particles used to be clipped from the overlay, so a
  // frozen body read as a dotless blue hole and the freeze/thaw
  // geography aged the confetti into patchwork over hours (the owner's
  // degradation report). The overlay's whole point is proof that every
  // particle exists, so draw ALL of them: sleeping slightly dimmed,
  // frozen more, both still clearly present.
  let fl = dflag[iid];
  var dim = 1.0;
  if (((fl >> 4u) & 1u) != 0u) { dim = 0.8; }
  if (((fl >> 5u) & 1u) != 0u) { dim = 0.5; }
  let p = dpos[iid];
  let half = 1.8;                              // fixed device px — hard dot, no scaling
  let scrX = (p.x - rp.camX) * rp.dpws;
  let scrY = (p.y - rp.camY) * rp.dpws;
  let cc = dcorner(vid);
  let dx = scrX + cc.x * half;
  let dy = scrY + cc.y * half;
  o.pos = vec4<f32>(dx / (rp.canvasW * 0.5) - 1.0, 1.0 - dy / (rp.canvasH * 0.5), 0.0, 1.0);
  o.uv  = cc;
  let h = iid * 2654435761u;                   // distinct bright colour per particle index
  let hv = vec3<f32>(f32((h >> 16u) & 255u), f32((h >> 8u) & 255u), f32(h & 255u)) / 255.0;
  o.col = (vec3<f32>(0.35, 0.35, 0.35) + 0.65 * hv) * dim;
  return o;
}

@fragment
fn fs(i : DOut) -> @location(0) vec4<f32> {
  if (dot(i.uv, i.uv) > 1.0) { discard; }      // round dot
  return vec4<f32>(i.col, 1.0);
}
`;

  /* ---- Stage 2 — pipelines + bind group ------------------------------
   * One bind-group layout shared by all 6 grid kernels (the Params
   * uniform + 7 storage bindings). countCells reads pos; scanLocal /
   * scanBlocks / scanAdd touch cellCount/cellStart/blockSums; scatter
   * touches cellCursor/cellOf/sortedIdx — declaring them all in one
   * layout keeps a single bind group for the whole buildGrid encoder.
   * -------------------------------------------------------------------- */
  function toyNativeShader(instance, source) {
    var factory = instance.toyNativeFactory;
    return factory && typeof factory.shaderVariant === 'function' ? factory.shaderVariant(source) : source;
  }

  function buildGridPipelines(instance) {
    var dev = instance.device;
    // v15.0 — the sparse kernels put 10 storage buffers on the grid layout
    // (the dense chain's own high-water mark is the 9-buffer P2G layout, so
    // in practice any device running the GPU path at all clears 10). On a
    // device that genuinely caps at 8-9 the layout stays at 8 entries, the
    // sparse pipelines are skipped and the dense path drives — same
    // graceful-degradation pattern as buildP2GPipelines.
    var lim = (dev.limits && dev.limits.maxStorageBuffersPerShaderStage) || 8;
    instance.sparseCapable = lim >= 10;
    if (!instance.sparseCapable) {
      try {
        console.log('LiquidWGPU v15: device maxStorageBuffersPerShaderStage=' +
          lim + ' < 10 — sparse block grid unavailable, dense grid drives.');
      } catch (_) {}
    }
    var entries = [
      { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
      { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
      { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      { binding: 6, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      { binding: 7, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } }
    ];
    if (instance.sparseCapable) {
      entries.push(
        { binding: 8,  visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 9,  visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 10, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } }
      );
    }
    var bgl = dev.createBindGroupLayout({ label: 'liquid.gridBGL', entries: entries });
    var layout = dev.createPipelineLayout({ bindGroupLayouts: [bgl] });
    function pipe(key, label, body, fallback) {
      queuePipeline(instance, instance.pipe, key, {
        label: label,
        layout: layout,
        compute: {
          module: dev.createShaderModule({ code: WGSL_GRID_COMMON + body }),
          entryPoint: 'main'
        }
      }, fallback);
    }
    instance.pipe = {};
    pipe('clearCells', 'liquid.clearCells', WGSL_CLEAR);
    pipe('countCells', 'liquid.countCells', WGSL_COUNT);
    pipe('scanLocal', 'liquid.scanLocal',  WGSL_SCAN_LOCAL);
    pipe('scanBlocks', 'liquid.scanBlocks', WGSL_SCAN_BLOCKS);
    pipe('scanAdd', 'liquid.scanAdd',    WGSL_SCAN_ADD);
    pipe('scatter', 'liquid.scatter',    WGSL_SCATTER);
    pipe('scatterSnow', 'snow.scatter', WGSL_SNOW_SCATTER);
    // v15.0 — the sparse block pipelines (grid-layout share). Wrapped so a
    // WGSL compile failure only disables the sparse path, never the grid.
    instance.sparseGridOK = false;
    if (instance.sparseCapable) {
      try {
        pipe('countCellsMark', 'liquid.countCellsMark',   instance.leanSteps ? countKernel(true, LEAN_REACH) : WGSL_COUNT_MARK, 'sparseGridOK');
        pipe('bitmapReset', 'liquid.bitmapReset',      WGSL_BITMAP_RESET, 'sparseGridOK');
        pipe('blockCompact', 'liquid.blockCompact',     WGSL_BLOCK_COMPACT, 'sparseGridOK');
        pipe('scanLocalSparse', 'liquid.scanLocalSparse',  WGSL_SCAN_LOCAL_SPARSE, 'sparseGridOK');
        pipe('scanBlocksSparse', 'liquid.scanBlocksSparse', WGSL_SCAN_BLOCKS_SPARSE, 'sparseGridOK');
        pipe('scanAddSparse', 'liquid.scanAddSparse',    WGSL_SCAN_ADD_SPARSE, 'sparseGridOK');
        pipe('clearCountSparse', 'liquid.clearCountSparse', WGSL_CLEAR_COUNT_SPARSE, 'sparseGridOK');
        instance.sparseGridOK = true;
      } catch (eSp) {
        try { console.log('LiquidWGPU v15: sparse grid pipelines failed (' + ((eSp && eSp.message) || eSp) + ') — dense grid drives.'); } catch (_) {}
      }
    }
    var bgEntries = [
      { binding: 0, resource: { buffer: instance.paramsBuf } },
      { binding: 1, resource: { buffer: instance.buf.pos } },
      { binding: 2, resource: { buffer: instance.buf.cellCount } },
      { binding: 3, resource: { buffer: instance.buf.cellStart } },
      { binding: 4, resource: { buffer: instance.buf.cellCursor } },
      { binding: 5, resource: { buffer: instance.buf.blockSums } },
      { binding: 6, resource: { buffer: instance.buf.cellOf } },
      { binding: 7, resource: { buffer: instance.buf.sortedIdx } }
    ];
    if (instance.sparseCapable) {
      bgEntries.push(
        { binding: 8,  resource: { buffer: instance.buf.blockBitmap } },
        { binding: 9,  resource: { buffer: instance.buf.blockList } },
        { binding: 10, resource: { buffer: instance.buf.blockMeta } }
      );
    }
    instance.bg = {
      grid: dev.createBindGroup({
        label: 'liquid.gridBG',
        layout: bgl,
        entries: bgEntries
      })
    };
    // This count layout binds only the resources countKernel uses. Adding
    // flags to the full sparse layout would exceed a 10-storage device limit.
    instance.buf.snowGrainDispatch = dev.createBuffer({label:'snow.spatialDispatch',size:16,
      usage:GPUBufferUsage.STORAGE|GPUBufferUsage.UNIFORM|GPUBufferUsage.INDIRECT|GPUBufferUsage.COPY_SRC|GPUBufferUsage.COPY_DST});
    var snowEntries = entries.filter(function(e) { return [0,1,2,6,8].indexOf(e.binding) >= 0; });
    snowEntries.push({binding:11,visibility:GPUShaderStage.COMPUTE,buffer:{type:'read-only-storage'}},
      {binding:12,visibility:GPUShaderStage.COMPUTE,buffer:{type:'storage'}});
    var snowBGL = dev.createBindGroupLayout({label:'snow.countBGL',entries:snowEntries});
    var snowLayout = dev.createPipelineLayout({bindGroupLayouts:[snowBGL]});
    function snowCountPipe(key, label, mark) {
      queuePipeline(instance, instance.pipe, key, {label:label,layout:snowLayout,
        compute:{module:dev.createShaderModule({code:WGSL_GRID_COMMON+snowCountKernel(mark)}),entryPoint:'main'}});
    }
    queuePipeline(instance, instance.pipe, 'resetSnowDispatch', {label:'snow.resetSpatialDispatch',layout:snowLayout,
      compute:{module:dev.createShaderModule({code:WGSL_GRID_COMMON+snowCountKernel(false)}),entryPoint:'resetDispatch'}});
    snowCountPipe('countSnow', 'snow.countCells',false);
    if (instance.sparseCapable) snowCountPipe('countSnowMark', 'snow.countCellsMark',true);
    var snowBinds = bgEntries.filter(function(e) { return [0,1,2,6,8].indexOf(e.binding) >= 0; });
    snowBinds.push({binding:11,resource:{buffer:instance.buf.flag}},
      {binding:12,resource:{buffer:instance.buf.snowGrainDispatch}});
    instance.bg.snowCount = dev.createBindGroup({label:'snow.countBG',layout:snowBGL,entries:snowBinds});
    instance.createToyLifecycleGrid = function (slots) {
      function variant(label, body, selected, sparse) {
        var declaration = '@group(0) @binding(11) var<storage, read> toySlots : array<vec4<u32>>;\n';
        if (body.split('  if (i >= gp.count) { return; }').length !== 2) throw new Error('Native lifecycle count/scatter marker differs.');
        var code = WGSL_GRID_COMMON + declaration + body.replace('  if (i >= gp.count) { return; }',
          '  if (i >= gp.count) { return; }\n  if (toySlots[i].x == 0u) { cellOf[i] = 0xffffffffu; return; }');
        var selectedEntries = entries.filter(function (e) { return selected.indexOf(e.binding) >= 0; });
        selectedEntries.push({binding:11,visibility:GPUShaderStage.COMPUTE,buffer:{type:'read-only-storage'}});
        var selectedBGL = dev.createBindGroupLayout({label:label+'.layout',entries:selectedEntries});
        var module = dev.createShaderModule({label:label,code:code});
        var binds = bgEntries.filter(function (e) {return selected.indexOf(e.binding)>=0;});
        binds.push({binding:11,resource:{buffer:slots}});
        return {module:module,pipeline:dev.createComputePipeline({label:label,
          layout:dev.createPipelineLayout({bindGroupLayouts:[selectedBGL]}),compute:{module:module,entryPoint:'main'}}),
          group:dev.createBindGroup({layout:selectedBGL,entries:binds})};
      }
      return {count:variant('toy.lifecycleCount',WGSL_COUNT,[0,1,2,6]),
        mark:variant('toy.lifecycleMark',WGSL_COUNT_MARK,[0,1,2,6,8]),
        scatter:variant('toy.lifecycleScatter',WGSL_SCATTER,[0,1,4,6,7])};
    };
    instance.gridReady = true;
  }

  /* ---- Stage 3 — P2G pipelines + bind group --------------------------
   * The 3 P2G kernels share one bind-group layout: the Params uniform
   * (binding 0), the 4 read-only particle buffers (pos/affine/aux/flag,
   * bindings 1-4) and the 5 read_write fixed-point cell accumulators
   * (bindings 5-9). Separate from the grid layout because P2G needs the
   * affine + aux + flag buffers the count-sort never touches.
   * -------------------------------------------------------------------- */
  // P2G needs 9 storage buffers bound in one compute stage. WebGPU only
  // guarantees 8 (the spec default / minimum). initDevice requests the
  // adapter's full maxStorageBuffersPerShaderStage, but a device that
  // genuinely caps below 9 cannot run this layout — bail cleanly and
  // leave p2gReady=false so the CPU solver keeps driving.
  var P2G_STORAGE_BUFFERS = 9;

  function buildP2GPipelines(instance) {
    var dev = instance.device;
    var lim = (dev.limits && dev.limits.maxStorageBuffersPerShaderStage) || 8;
    if (lim < P2G_STORAGE_BUFFERS) {
      try {
        console.log('LiquidWGPU Stage 3: device maxStorageBuffersPerShaderStage=' +
          lim + ' < ' + P2G_STORAGE_BUFFERS + ' — P2G unavailable, CPU solver stays.');
      } catch (_) {}
      return;
    }
    var entries = [
      { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
      { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
      { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
      { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
      { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
      { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      { binding: 6, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      { binding: 7, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      { binding: 8, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      { binding: 9, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } }
    ];
    // v15.0 — the sparse variants (indirect normalize + the end-of-sub-step
    // accumulator clear) read the active-block list at binding 10.
    if (instance.sparseCapable) {
      entries.push({ binding: 10, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } });
    }
    var bgl = dev.createBindGroupLayout({ label: 'liquid.p2gBGL', entries: entries });
    var layout = dev.createPipelineLayout({ bindGroupLayouts: [bgl] });
    function pipe(key, label, body, fallback) {
      queuePipeline(instance, instance.p2gPipe, key, {
        label: label,
        layout: layout,
        compute: {
          module: dev.createShaderModule({ code: toyNativeShader(instance, WGSL_P2G_COMMON + body) }),
          entryPoint: 'main'
        }
      }, fallback);
    }
    instance.p2gPipe = {};
    pipe('clear', 'liquid.p2gClear',     WGSL_P2G_CLEAR);
    pipe('scatter', 'liquid.p2gScatter',   WGSL_P2G_SCATTER);
    pipe('normalize', 'liquid.p2gNormalize', WGSL_P2G_NORMALIZE);
    instance.sparseP2GOK = false;
    if (instance.sparseCapable) {
      try {
        pipe('normalizeSparse', 'liquid.p2gNormalizeSparse',
          sparseListBind(10) + cellEntrySparse(WGSL_P2G_NORMALIZE_BODY), 'sparseP2GOK');
        pipe('clearSparse', 'liquid.p2gClearSparse',
          sparseListBind(10) + cellEntrySparse(WGSL_CLEAR_P2G_SPARSE_BODY), 'sparseP2GOK');
        instance.sparseP2GOK = true;
      } catch (eSp) {
        try { console.log('LiquidWGPU v15: sparse P2G pipelines failed (' + ((eSp && eSp.message) || eSp) + ') — dense grid drives.'); } catch (_) {}
      }
    }
    var bgEntries = [
      { binding: 0, resource: { buffer: instance.paramsBuf } },
      { binding: 1, resource: { buffer: instance.buf.pos } },
      { binding: 2, resource: { buffer: instance.buf.affine } },
      { binding: 3, resource: { buffer: instance.buf.aux } },
      { binding: 4, resource: { buffer: instance.buf.flag } },
      { binding: 5, resource: { buffer: instance.buf.cellMass } },
      { binding: 6, resource: { buffer: instance.buf.cellOilMass } },
      { binding: 7, resource: { buffer: instance.buf.cellAeration } },
      { binding: 8, resource: { buffer: instance.buf.cellVX } },
      { binding: 9, resource: { buffer: instance.buf.cellVY } }
    ];
    if (instance.sparseCapable) {
      bgEntries.push({ binding: 10, resource: { buffer: instance.buf.blockList } });
    }
    instance.p2gBG = dev.createBindGroup({
      label: 'liquid.p2gBG',
      layout: bgl,
      entries: bgEntries
    });
    instance.p2gReady = true;
  }

  /* ---- Stage 4 — pressure + grid-update pipelines --------------------
   * Two bind-group layouts (see WGSL_GRID2_PRELUDE comment): the pressure
   * layout (7 storage buffers) drives clearDV + gridPressure; the grid-
   * update layout (8 storage buffers) drives gridUpdate. Both stay within
   * the 8-storage-buffer WebGPU floor, so unlike the P2G layout no extra
   * device-limit check is needed. Gated on p2gReady — the Stage-4 kernels
   * read the P2G cell accumulators, so without the P2G pipelines there is
   * nothing to pressure-solve.
   * -------------------------------------------------------------------- */
  function buildGrid2Pipelines(instance) {
    if (!instance.p2gReady) {
      try { console.log('LiquidWGPU Stage 4: P2G unavailable — pressure/grid kernels skipped, CPU solver stays.'); } catch (_) {}
      return;
    }
    var dev = instance.device;

    // --- pressure layout: uniform + 7 storage buffers (bindings 1..7)
    //     + the v14.26 SimParams uniform (binding 8). SimParams is a second
    //     UNIFORM — uniforms have their own per-stage limit, so the
    //     8-storage-buffer floor is untouched. clearDV shares the layout
    //     but does not reference `sp`; gridPressure reads it. ---
    var pEntries = [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 6, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 7, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 8, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        // v25.56 BATH B1: the heat accumulator. 8 storage buffers dense,
        // 9 sparse (with blockList below): both within what the dense (9
        // via P2G) and sparse (10) chains already require, so no new
        // device-limit gate is needed.
        { binding: 9, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } }
    ];
    if (instance.sparseCapable) {
      // The sparse heat normalize/clear variants read blockList at 10.
      pEntries.push({ binding: 10, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } });
    }
    var pBgl = dev.createBindGroupLayout({
      label: 'liquid.pressureBGL',
      entries: pEntries
    });
    var pLayout = dev.createPipelineLayout({ bindGroupLayouts: [pBgl] });
    function pPipe(key, label, body, fallback) {
      queuePipeline(instance, instance.grid2Pipe, key, {
        label: label,
        layout: pLayout,
        compute: {
          // v14.26 — the SimParams struct + its binding (8) appended after
          // the pressure buffer header so gridPressure can read `sp`.
          module: dev.createShaderModule({
            code: toyNativeShader(instance, WGSL_GRID2_PRELUDE + WGSL_PRESSURE_BUFS +
                  WGSL_SIM_PARAMS + simBind(8) + body)
          }),
          entryPoint: 'main'
        }
      }, fallback);
    }

    // --- grid-update layout: uniform + 8 storage buffers (bindings 1..8)
    //     + the Stage-8 GameParams uniform (binding 9) + the v14.26
    //     SimParams uniform (binding 10). Both GameParams and SimParams are
    //     UNIFORMs — uniforms have their own per-stage limit, so the
    //     8-storage-buffer floor is untouched. ---
    var uEntries = [
      { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
      { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      { binding: 6, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      { binding: 7, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      { binding: 8, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      { binding: 9, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
      { binding: 10, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } }
    ];
    // v15.0 — the sparse gridUpdate + the end-of-sub-step DV/velocity clear
    // read the active-block list at binding 11 (a 9th storage buffer; the
    // dense chain already requires 9 via the P2G layout).
    if (instance.sparseCapable) {
      uEntries.push({ binding: 11, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } });
    }
    // v15.1 — the terrain mask for the rocket-wake occlusion march
    // (wakeLineClear). Read-only; same buffer the boundary/collide layouts
    // bind. Dense layout lands at 9 storage buffers (the GPU path already
    // requires 9 via P2G), sparse at 10 (already required).
    uEntries.push({ binding: 12, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } });
    if (instance.curveBoundary) uEntries.push.apply(uEntries,instance.curveBoundary.uniformLayouts ? instance.curveBoundary.uniformLayouts(13) :
      [{binding:13,visibility:GPUShaderStage.COMPUTE,buffer:{type:'uniform'}}]);
    var uBgl = dev.createBindGroupLayout({
      label: 'liquid.gridUpdateBGL',
      entries: uEntries
    });
    var uLayout = dev.createPipelineLayout({ bindGroupLayouts: [uBgl] });
    // GameParams binding line for the grid-update layout (binding 9).
    var gameBindGrid = '\n@group(0) @binding(9) var<uniform> gameP : GameParams;\n';

    function uPipe(key, label, code, fallback) {
      if (instance.curveBoundary) code = instance.curveBoundary.specialize(code,13);
      queuePipeline(instance, instance.grid2Pipe, key, {
        label: label,
        layout: uLayout,
        compute: {
          module: dev.createShaderModule({ code: code }),
          entryPoint: 'main'
        }
      }, fallback);
    }
    instance.grid2Pipe = {};
    pPipe('clearDV', 'liquid.clearDV',      WGSL_DV_CLEAR);
    pPipe('pressure', 'liquid.gridPressure', WGSL_GRID_PRESSURE);
    // v25.56 BATH B1: per-cell heat mass-normalize (pressure layout).
    pPipe('heatNormalize', 'liquid.heatNormalize', cellEntryDense(WGSL_HEAT_NORMALIZE_BODY));
    // Stage 8 — gridUpdate carries the game-coupled wake code: the
    // GameParams struct + binding + gridWake() before the kernel body
    // that calls it. v14.26 — the SimParams struct + its binding (10)
    // so the kernel can read `sp` (live gravity). v15.1 — the wake
    // terrain block (binding 12 + wakeLineClear) for plume occlusion.
    uPipe('gridUpdate', 'liquid.gridUpdate',
        WGSL_GRID2_PRELUDE + WGSL_GRIDUPDATE_BUFS +
        WGSL_GAME_PARAMS + gameBindGrid +
        WGSL_GUEST_GEOMETRY +
        WGSL_SIM_PARAMS + simBind(10) +
        WGSL_WAKE_TERRAIN + WGSL_GRID_WAKE +
        WGSL_GRID_UPDATE);
    if (instance.particleRegularization) {
      // Pressure companions may replace the native impulse, but density and
      // aeration still need a current particle/grid sample. Material-state
      // companions are excluded at dispatch because they own aux.x.
      var densityEnd = WGSL_GRID_PRESSURE.indexOf('  // Weakly-compressible pressure.');
      if (densityEnd < 0) throw new Error('Water density gather marker differs.');
      pPipe('densityOnly', 'liquid.measureDensity',
        WGSL_GRID_PRESSURE.slice(0, densityEnd) + '}\n');
    }
    instance.sparseGrid2OK = false;
    if (instance.sparseCapable) {
      try {
        // v15.0 — same physics text as the dense gridUpdate, sparse entry.
        uPipe('gridUpdateSparse', 'liquid.gridUpdateSparse',
          WGSL_GRID2_PRELUDE + WGSL_GRIDUPDATE_BUFS +
          WGSL_GAME_PARAMS + gameBindGrid +
          WGSL_GUEST_GEOMETRY +
          WGSL_SIM_PARAMS + simBind(10) +
          WGSL_WAKE_TERRAIN + WGSL_GRID_WAKE +
          WGSL_GRID_UPDATE_HELPERS + sparseListBind(11) +
          cellEntrySparse(WGSL_GRID_UPDATE_BODY), 'sparseGrid2OK');
        // v15.0 — end-of-sub-step clear, grid2-layout share (DV + vel).
        uPipe('clearGrid2Sparse', 'liquid.clearGrid2Sparse',
          WGSL_GRID2_PRELUDE + WGSL_GRIDUPDATE_BUFS +
          sparseListBind(11) +
          cellEntrySparse(WGSL_CLEAR_GRID2_SPARSE_BODY), 'sparseGrid2OK');
        // v25.56 BATH B1: sparse heat normalize + the pressure-layout
        // share of the end-of-sub-step clear (blockList at binding 10).
        pPipe('heatNormalizeSparse', 'liquid.heatNormalizeSparse',
          sparseListBind(10) + cellEntrySparse(WGSL_HEAT_NORMALIZE_BODY), 'sparseGrid2OK');
        pPipe('heatClearSparse', 'liquid.heatClearSparse',
          sparseListBind(10) + cellEntrySparse(WGSL_HEAT_CLEAR_SPARSE_BODY), 'sparseGrid2OK');
        instance.sparseGrid2OK = true;
      } catch (eSp) {
        try { console.log('LiquidWGPU v15: sparse grid2 pipelines failed (' + ((eSp && eSp.message) || eSp) + ') — dense grid drives.'); } catch (_) {}
      }
    }
    // Pressure bind group — note cellMass / cellAeration are bound as
    // plain 'storage' (read-only in WGSL via atomicLoad; the layout entry
    // is 'storage' because the buffers are atomic<i32>).
    var pBgEntries = [
        { binding: 0, resource: { buffer: instance.paramsBuf } },
        { binding: 1, resource: { buffer: instance.buf.pos } },
        { binding: 2, resource: { buffer: instance.buf.aux } },
        { binding: 3, resource: { buffer: instance.buf.flag } },
        { binding: 4, resource: { buffer: instance.buf.cellMass } },
        { binding: 5, resource: { buffer: instance.buf.cellAeration } },
        { binding: 6, resource: { buffer: instance.buf.cellDVX } },
        { binding: 7, resource: { buffer: instance.buf.cellDVY } },
        { binding: 8, resource: { buffer: instance.simParamsBuf } },
        { binding: 9, resource: { buffer: instance.buf.cellHeat } }   // v25.56 bath
    ];
    if (instance.sparseCapable) {
      pBgEntries.push({ binding: 10, resource: { buffer: instance.buf.blockList } });
    }
    instance.pressureBG = dev.createBindGroup({
      label: 'liquid.pressureBG',
      layout: pBgl,
      entries: pBgEntries
    });
    instance.gridUpdateBGs = [];
    for (var gbs = 0; gbs < frameSlots(instance); gbs++) {
      var uBgEntries = [
        { binding: 0, resource: { buffer: instance.paramsBuf } },
        { binding: 1, resource: { buffer: instance.buf.cellMass } },
        { binding: 2, resource: { buffer: instance.buf.cellOilMass } },
        { binding: 3, resource: { buffer: instance.buf.cellVX } },
        { binding: 4, resource: { buffer: instance.buf.cellVY } },
        { binding: 5, resource: { buffer: instance.buf.cellDVX } },
        { binding: 6, resource: { buffer: instance.buf.cellDVY } },
        { binding: 7, resource: { buffer: instance.buf.cellVelX } },
        { binding: 8, resource: { buffer: instance.buf.cellVelY } },
        { binding: 9, resource: { buffer: instance.gameParamsBufs[gbs] } },
        { binding: 10, resource: { buffer: instance.simParamsBuf } }
      ];
      if (instance.sparseCapable) {
        uBgEntries.push({ binding: 11, resource: { buffer: instance.buf.blockList } });
      }
      uBgEntries.push({ binding: 12, resource: { buffer: instance.buf.terrainMask } });
      if (instance.curveBoundary) uBgEntries.push.apply(uBgEntries,instance.curveBoundary.uniformBindings ? instance.curveBoundary.uniformBindings(13,gbs) :
        [{binding:13,resource:{buffer:instance.curveBoundary.buffers[gbs]}}]);
      instance.gridUpdateBGs.push(dev.createBindGroup({
        label: 'liquid.gridUpdateBG.' + gbs,
        layout: uBgl,
        entries: uBgEntries
      }));
    }
    instance.gridUpdateBG = instance.gridUpdateBGs[0];

    // --- grid-boundary layout (v14.3): uniform + 5 storage buffers + the
    //     v14.26 SimParams uniform (binding 6). The tile-boundary
    //     reflection + floor/wall friction tail of the CPU liquidUpdateGrid,
    //     ported as its own kernel — gridUpdate's layout is already at the
    //     8-storage-buffer floor, and this kernel additionally needs the
    //     terrain mask. SimParams is a uniform, so the floor is untouched.
    //     v15.0 — the sparse variant reads blockList at binding 7. ---
    var bEntries = [
      { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
      { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
      { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
      { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
      { binding: 6, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } }
    ];
    if (instance.sparseCapable) {
      bEntries.push({ binding: 7, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } });
    }
    // v26.63: per-cell calm field for the lateral-reach locality.
    bEntries.push({ binding: 8, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } });
    var bBgl = dev.createBindGroupLayout({
      label: 'liquid.gridBoundaryBGL',
      entries: bEntries
    });
    var bLayout = dev.createPipelineLayout({ bindGroupLayouts: [bBgl] });
    queuePipeline(instance, instance.grid2Pipe, 'gridBoundary', {
      label: 'liquid.gridBoundary',
      layout: bLayout,
      compute: {
        // v14.26 — the SimParams struct + its binding (6) prepended so the
        // boundary kernel reads the live wall-bounce / friction constants.
        module: dev.createShaderModule({
          code: WGSL_SIM_PARAMS + simBind(6) + WGSL_GRID_BOUNDARY
        }),
        entryPoint: 'main'
      }
    });
    if (instance.sparseCapable && instance.sparseGrid2OK) {
      try {
        queuePipeline(instance, instance.grid2Pipe, 'gridBoundarySparse', {
          label: 'liquid.gridBoundarySparse',
          layout: bLayout,
          compute: {
            module: dev.createShaderModule({
              code: WGSL_SIM_PARAMS + simBind(6) + WGSL_GRID_BOUNDARY_HEAD +
                    sparseListBind(7) + cellEntrySparse(WGSL_GRID_BOUNDARY_BODY)
            }),
            entryPoint: 'main'
          }
        }, 'sparseGrid2OK');
      } catch (eSp) {
        instance.sparseGrid2OK = false;
        try { console.log('LiquidWGPU v15: sparse boundary pipeline failed (' + ((eSp && eSp.message) || eSp) + ') — dense grid drives.'); } catch (_) {}
      }
    }
    var bBgEntries = [
      { binding: 0, resource: { buffer: instance.paramsBuf } },
      { binding: 1, resource: { buffer: instance.buf.cellMass } },
      { binding: 2, resource: { buffer: instance.buf.cellOilMass } },
      { binding: 3, resource: { buffer: instance.buf.cellVelX } },
      { binding: 4, resource: { buffer: instance.buf.cellVelY } },
      { binding: 5, resource: { buffer: instance.buf.terrainMask } },
      { binding: 6, resource: { buffer: instance.simParamsBuf } }
    ];
    if (instance.sparseCapable) {
      bBgEntries.push({ binding: 7, resource: { buffer: instance.buf.blockList } });
    }
    bBgEntries.push({ binding: 8, resource: { buffer: instance.buf.calmCell } });   // v26.63
    instance.gridBoundaryBG = dev.createBindGroup({
      label: 'liquid.gridBoundaryBG',
      layout: bBgl,
      entries: bBgEntries
    });
    // v26.67: the CELL-STATE pass (per-cell calm field). Its own tiny
    // pass between pressure and gridUpdate because the grid-update bind
    // group already sits at the 8-storage-buffer floor. Auto layouts;
    // dense and sparse keep separate bind groups. (Until v26.66 this
    // pass also hosted the v26.61 temporal pressure filter, a measured
    // dead end that shipped permanently disabled yet still read and
    // wrote a 16.8 MB prevDV buffer for every active cell every substep;
    // that machinery is deleted, the dead-end LESSON stays in TUNING.md.)
    var WGSL_CELL_STATE_HEAD = /* wgsl */ `
struct P2GParams {
  count:u32, gridW:u32, gridH:u32, originX:u32, originY:u32, cells:u32,
  stepDt:f32, invCell:f32,
};
@group(0) @binding(0) var<uniform> gp : P2GParams;
@group(0) @binding(5) var<storage, read_write> csVX   : array<atomic<i32>>;
@group(0) @binding(6) var<storage, read_write> csVY   : array<atomic<i32>>;
@group(0) @binding(7) var<storage, read_write> csMass : array<atomic<i32>>;
@group(0) @binding(8) var<storage, read_write> calmCell : array<f32>;
`;
    var WGSL_CELL_STATE_BODY = /* wgsl */ `
  if (c >= gp.cells) { return; }
  // v26.63: per-cell calm field update. A cell's calm falls fast while
  // ITS water moves over 24 px/s and rises slowly as it stills; empty
  // cells drift calm so vacated splash zones re-arm. Fixed-point scales
  // cancel in momentum / mass, so the speed needs no decode constant.
  if (sp.local.x > 0.0) {
    var cc = calmCell[c];
    // v26.64: a cell leaving the open mark (-1 sentinel) rebuilds calm
    // from zero through the normal rise, keeping the 6 s runout grace.
    if (cc < 0.0) { cc = 0.0; }
    let pxPerStep = 1.0 / max(gp.stepDt * gp.invCell, 0.000001);
    let mFx = f32(atomicLoad(&csMass[c]));
    var lively = false;
    if (mFx > 0.0) {
      let cvx = (f32(atomicLoad(&csVX[c])) / mFx) * pxPerStep;
      let cvy = (f32(atomicLoad(&csVY[c])) / mFx) * pxPerStep;
      lively = (cvx * cvx + cvy * cvy) > 576.0;
    }
    // Lateral spread: a runout sheet's toe creeps under the 24 px/s bar
    // with fast water right behind it, and without this it froze early
    // (measured: pour runout 94 px vs 127 with the global exemption).
    // A neighbour flowing over 32 px/s marks this cell lively too; the
    // shallow band's suppressed fizz is 8-15 px/s everywhere, so it
    // cannot chain-hold itself through this path.
    if (!lively) {
      let col2 = c % gp.gridW;
      if (col2 > 0u) {
        let mL = f32(atomicLoad(&csMass[c - 1u]));
        if (mL > 0.0) {
          let lx = (f32(atomicLoad(&csVX[c - 1u])) / mL) * pxPerStep;
          let ly = (f32(atomicLoad(&csVY[c - 1u])) / mL) * pxPerStep;
          if (lx * lx + ly * ly > 1024.0) { lively = true; }
        }
      }
      if (!lively && col2 + 1u < gp.gridW) {
        let mR = f32(atomicLoad(&csMass[c + 1u]));
        if (mR > 0.0) {
          let rx = (f32(atomicLoad(&csVX[c + 1u])) / mR) * pxPerStep;
          let ry = (f32(atomicLoad(&csVY[c + 1u])) / mR) * pxPerStep;
          if (rx * rx + ry * ry > 1024.0) { lively = true; }
        }
      }
    }
    if (lively) { cc = cc - gp.stepDt / 0.3; }
    else { cc = cc + gp.stepDt / 6.0; }
    // v26.64 OPENNESS CONTAGION. The boundary seeds truly open cells
    // with the -1 sentinel (its row walk sees open air within 16
    // cells); here the mark spreads laterally through connected
    // supported water, one cell per substep, so the interior of a wide
    // draining sheet releases too. Spread requires real water on both
    // sides of the hop (no jumping across mist), and it keys on the
    // SENTINEL only: ordinary lively low calm never spreads, so a
    // sloshing walled basin cannot chain-hold itself (no seed, no
    // contagion; the moment the seeds drain away every marked cell
    // falls back to the normal rise above).
    // v26.64 GRADIENT openness contagion (history in TUNING.md v26.64).
    // Each hop from a -1 seed WEAKENS the mark by 0.004 (about 125
    // cells of reach at the -0.5 consumer threshold), so a cell stays
    // marked only while a monotone path links it to a LIVE seed:
    // orphaned blocks drift up one step per substep and collapse, and
    // mutual holding is arithmetically impossible (an equality-spread
    // version latched whole basins marked forever). Spread runs along
    // the bed only, plus the bed-anchored vertical climb; surface rows
    // (full water below) can never carry the mark.
    var src = 0.0;
    if (mFx > 0.5 * ${FIXED_SCALE}) {
      var bedHere = true;
      let cB = c + gp.gridW;
      if (cB < gp.cells && f32(atomicLoad(&csMass[cB])) > 0.5 * ${FIXED_SCALE}) {
        bedHere = false;
      }
      if (bedHere) {
        let col3 = c % gp.gridW;
        if (col3 > 0u && f32(atomicLoad(&csMass[c - 1u])) > 0.5 * ${FIXED_SCALE}) {
          src = min(src, calmCell[c - 1u] + 0.004);
        }
        if (col3 + 1u < gp.gridW && f32(atomicLoad(&csMass[c + 1u])) > 0.5 * ${FIXED_SCALE}) {
          src = min(src, calmCell[c + 1u] + 0.004);
        }
      } else if (cB < gp.cells) {
        src = min(src, calmCell[cB] + 0.004);
      }
    }
    if (src < -0.5) { calmCell[c] = src; }
    else { calmCell[c] = clamp(cc, 0.0, 1.0); }
  }
`;
    try {
      queuePipeline(instance, instance, 'cellStatePipe', {
        label: 'liquid.cellState',
        layout: 'auto',
        compute: {
          module: dev.createShaderModule({
            code: WGSL_SIM_PARAMS + simBind(4) + WGSL_CELL_STATE_HEAD +
                  cellEntryDense(WGSL_CELL_STATE_BODY)
          }),
          entryPoint: 'main'
        }
      }, true, function () {
        instance.cellStateBG = dev.createBindGroup({
          label: 'liquid.cellStateBG',
          layout: instance.cellStatePipe.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: instance.paramsBuf } },
            { binding: 4, resource: { buffer: instance.simParamsBuf } },
            { binding: 5, resource: { buffer: instance.buf.cellVX } },
            { binding: 6, resource: { buffer: instance.buf.cellVY } },
            { binding: 7, resource: { buffer: instance.buf.cellMass } },
            { binding: 8, resource: { buffer: instance.buf.calmCell } }
          ]
        });
      });
      if (instance.sparseCapable && instance.sparseGrid2OK) {
        queuePipeline(instance, instance, 'cellStatePipeSparse', {
          label: 'liquid.cellStateSparse',
          layout: 'auto',
          compute: {
            module: dev.createShaderModule({
              code: WGSL_SIM_PARAMS + simBind(4) + WGSL_CELL_STATE_HEAD +
                    sparseListBind(9) + cellEntrySparse(WGSL_CELL_STATE_BODY)
            }),
            entryPoint: 'main'
          }
        }, true, function () {
          instance.cellStateBGSparse = dev.createBindGroup({
            label: 'liquid.cellStateBGSparse',
            layout: instance.cellStatePipeSparse.getBindGroupLayout(0),
            entries: [
              { binding: 0, resource: { buffer: instance.paramsBuf } },
              { binding: 4, resource: { buffer: instance.simParamsBuf } },
              { binding: 5, resource: { buffer: instance.buf.cellVX } },
              { binding: 6, resource: { buffer: instance.buf.cellVY } },
              { binding: 7, resource: { buffer: instance.buf.cellMass } },
              { binding: 8, resource: { buffer: instance.buf.calmCell } },
              { binding: 9, resource: { buffer: instance.buf.blockList } }
            ]
          });
        });
      }
    } catch (eCs) {
      instance.cellStatePipe = null;
      instance.cellStatePipeSparse = null;
      try { console.log('LiquidWGPU v26.67: cell-state pipeline failed (' + ((eCs && eCs.message) || eCs) + '), calm field off.'); } catch (_) {}
    }
    instance.grid2Ready = true;
    buildSparseGridFusion(instance);
  }

  // v15.0 — is the sparse block path driving this chain? All three sparse
  // pipeline shares must have built and the live lever must be on;
  // sparseVeto is runFrame's per-frame hybrid gate (small bboxes run the
  // dense chain — its cost is linear in cells, so under the threshold it
  // beats the sparse bookkeeping). Harness/self-test chains run before any
  // live frame (veto false) or after uploadParticles' denseClearAll, so
  // they exercise the lever-selected path either way.
  function useSparse(instance) {
    // The opt-in multi-material grid owns dense packed momentum planes.
    if (instance.materialSlip) return false;
    return !!(LIQUID_SPARSE && !instance.sparseVeto && instance.sparseGridOK &&
              instance.sparseP2GOK && instance.sparseGrid2OK);
  }

  /* Run the Stage-4 pressure + grid-update kernels in one command
   * encoder, chained after the P2G pass:
   *   clearDV    -> zero the cellDVX/cellDVY pressure-impulse accumulators
   *   gridPressure -> per particle: gather density/aeration, scatter the
   *                   pressure impulse into cellDVX/cellDVY
   *   gridUpdate -> per cell: resolve velocity from momentum + impulse,
   *                 add gravity, write cellVelX/cellVelY
   *   gridBoundary -> per cell: tile-boundary reflection + floor/wall
   *                 friction on the resolved velocity (v14.3)
   * Assumes runP2G() already populated cellMass/cellOilMass/cellAeration/
   * cellVX/cellVY for the current grid. */
  function runGrid2(instance, substepSlot, liveChain, lean) {
    if (!instance.grid2Ready) return;
    var g = instance.grid;
    if (!g || g.cells <= 0) return;
    var count = instance.uploadedCount | 0;
    var dev = instance.device;
    var P = instance.grid2Pipe;
    // v14.26 — refresh the live physics uniform before the pressure +
    // grid-update kernels read it. queue.writeBuffer is ordered before the
    // submit that follows (live batch or standalone), so the kernels see
    // the current LIQUID_* values.
    writeSimParams(instance);
    var cellGroups = Math.ceil(g.cells / WG);
    var partGroups = Math.max(1, Math.ceil(count / WG));
    var sparse = useSparse(instance);
    // The toy may explicitly attach a pressure-gradient experiment after
    // boot verification. An omitted model keeps the original passes intact.
    var airModel = liveChain && instance.pressureModel && instance.pressureModel.enabled
      ? instance.pressureModel : null;
    var enc = liquidEncoder(instance, 'liquid.runGrid2');
    if (instance.frameEncoder) instance.frameSparseFieldsClear = false;
    var cp = enc.beginComputePass({ label: 'liquid.grid2' });

    // 1. clearDV — zero the pressure-impulse accumulators over [0, cells).
    //    v15.0 sparse: SKIPPED — already zero (global-zero invariant).
    if (!sparse) {
      cp.setPipeline(P.clearDV);
      cp.setBindGroup(0, instance.pressureBG);
      cp.dispatchWorkgroups(cellGroups);
    }

    if (count > 0 && (!airModel || airModel.particlePressure === true)) {
      // 2. gridPressure — per awake particle: gather + scatter impulse.
      // A coarse pressure model can retain this local density response.
      // It also refreshes aux.x for particle separation and rendering.
      // Models carrying material density in aux.x must leave this off.
      cp.setPipeline(P.pressure);
      cp.setBindGroup(0, instance.pressureBG);
      cp.dispatchWorkgroups(partGroups);
    } else if (count > 0 && instance.particleRegularization && !airModel.preserveMaterialState) {
      cp.setPipeline(P.densityOnly);
      cp.setBindGroup(0, instance.pressureBG);
      cp.dispatchWorkgroups(partGroups);
    }

    // 2b. heatNormalize, v25.56 BATH B1: mass-normalize the heat field
    //     the pressure pass splat. Dispatched only while the bath is live
    //     (non-bath players pay nothing; the kernel also self-gates).
    if (LIQUID_BATH_ON) {
      var hnSparse = sparse && P.heatNormalizeSparse;
      cp.setPipeline(hnSparse ? P.heatNormalizeSparse : P.heatNormalize);
      cp.setBindGroup(0, instance.pressureBG);
      if (hnSparse) { dispatchBlocks(instance, cp); }
      else { cp.dispatchWorkgroups(cellGroups); }
    }

    // 2c. cell-state pass (per-cell calm field), LIVE CHAIN ONLY: the
    //     numbered test harness calls runGrid2 without liveChain, so
    //     the fr() references stay exact.
    if (liveChain && !lean && LIQUID_CALM_LOCAL > 0 && instance.cellStatePipe) {
      var csSp = sparse && instance.cellStatePipeSparse;
      cp.setPipeline(csSp ? instance.cellStatePipeSparse : instance.cellStatePipe);
      cp.setBindGroup(0, csSp ? instance.cellStateBGSparse : instance.cellStateBG);
      if (csSp) { dispatchBlocks(instance, cp); }
      else { cp.dispatchWorkgroups(cellGroups); }
    }

    // 3. gridUpdate — per cell: resolve velocity + gravity. v15.0 sparse:
    //    active blocks only (indirect); massy cells only exist there.
    cp.setPipeline(sparse ? P.gridUpdateSparse : P.gridUpdate);
    var gridUpdateBG = instance.gridUpdateBGs && instance.gridUpdateBGs[substepSlot | 0];
    cp.setBindGroup(0, gridUpdateBG || instance.gridUpdateBG);
    if (sparse) { dispatchBlocks(instance, cp); }
    else { cp.dispatchWorkgroups(cellGroups); }

    if (airModel) {
      cp.end();
      airModel.encode(enc, instance, substepSlot | 0);
      cp = enc.beginComputePass({ label: 'liquid.grid2.afterAir' });
    }

    // 4. gridBoundary — per cell: tile-boundary reflection + floor/wall
    //    friction on the resolved velocity (v14.3 — the CPU
    //    liquidUpdateGrid boundary tail, finally ported).
    if (!airModel || !airModel.handlesGridBoundary) {
      cp.setPipeline(sparse ? P.gridBoundarySparse : P.gridBoundary);
      cp.setBindGroup(0, instance.gridBoundaryBG);
      if (sparse) { dispatchBlocks(instance, cp); }
      else { cp.dispatchWorkgroups(cellGroups); }
    }

    cp.end();
    liquidSubmit(instance, enc);
  }

  /* v15.0 — end-of-FRAME sparse clear: re-zero every cell buffer the LAST
   * sub-step dirtied, active blocks only (three indirect dispatches, one
   * per bind-group share). Together with buildGrid's clearPrev (which
   * handles sub-steps 2..N inside a frame, where the grid mapping is
   * constant) this maintains the global-zero invariant that lets the
   * sparse chain drop ALL its full-grid clear passes, and guarantees
   * reads that reach one cell past a stencil into a now-inactive block
   * (the viscosity gather) see true zeros. It must run before the next
   * frame recomputes the grid mapping — a deferred clear under a MOVED
   * origin/gridW would zero the wrong cells and leak dirt.
   * cellStart/cellCursor/sortedIdx are left as-is: they are only ever
   * read through segments of cells whose cellCount > 0. */
  function runSparseEndClear(instance) {
    if (!useSparse(instance)) return;
    var g = instance.grid;
    if (!g || g.cells <= 0) return;
    var dev = instance.device;
    buildSparseGridFusion(instance);
    var enc = liquidEncoder(instance, 'liquid.sparseEndClear');
    var cp = enc.beginComputePass({ label: 'liquid.sparseEndClear' });
    if(instance.sparseClearFusion && (!instance.frameEncoder || !instance.frameSparseFieldsClear)) {
      cp.setPipeline(instance.sparseClearFusion.pipeline);cp.setBindGroup(0,instance.sparseClearFusion.group);dispatchBlocks(instance, cp);
      if(instance.frameEncoder)instance.frameSparseFieldsClear=true;
    }else {
    cp.setPipeline(instance.pipe.clearCountSparse);
    cp.setBindGroup(0, instance.bg.grid);
    dispatchBlocks(instance, cp);
    if (!instance.frameEncoder || !instance.frameSparseFieldsClear) {
      cp.setPipeline(instance.p2gPipe.clearSparse);
      cp.setBindGroup(0, instance.p2gBG);
      dispatchBlocks(instance, cp);
      cp.setPipeline(instance.grid2Pipe.clearGrid2Sparse);
      cp.setBindGroup(0, instance.gridUpdateBG);
      dispatchBlocks(instance, cp);
      // v25.56 BATH B1: pressure-layout share (cellHeat). Always cleared
      // when the pipe exists so a bath toggled off leaves no stale field.
      if (instance.grid2Pipe.heatClearSparse) {
        cp.setPipeline(instance.grid2Pipe.heatClearSparse);
        cp.setBindGroup(0, instance.pressureBG);
        dispatchBlocks(instance, cp);
      }
      if (instance.frameEncoder) instance.frameSparseFieldsClear = true;
    }
    }
    cp.end();
    liquidSubmit(instance, enc);
  }

  /* ---- Stage 5 — G2P pipeline + bind group ---------------------------
   * One bind-group layout (the Params uniform + 6 storage buffers): pos /
   * affine / aux / flag are read_write (the gather writes the new particle
   * state back), cellVelX / cellVelY are read-only (the resolved velocity
   * the Stage-4 gridUpdate produced). 7 storage bindings stay within the
   * 8-buffer WebGPU floor, so — like the Stage-4 pressure layout — no
   * extra device-limit check is needed. Gated on grid2Ready: G2P gathers
   * cellVelX/cellVelY, so without the Stage-4 grid-update pipeline there
   * is nothing to gather.
   * -------------------------------------------------------------------- */
  function buildG2PPipelines(instance) {
    if (!instance.grid2Ready) {
      try { console.log('LiquidWGPU Stage 5: pressure/grid unavailable — G2P kernel skipped, CPU solver stays.'); } catch (_) {}
      return;
    }
    var dev = instance.device;
    // 6 storage buffers (bindings 1..6) + the v14.26 SimParams uniform
    // (binding 7). SimParams is a uniform — the 8-storage-buffer floor is
    // untouched.
    var bgl = dev.createBindGroupLayout({
      label: 'liquid.g2pBGL',
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 6, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 7, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        // v25.56 BATH B1: cellHeat (7 storage buffers, still within the
        // 8-storage-buffer WebGPU floor this layout has always relied on).
        { binding: 8, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        // v26.63: per-cell calm field (8th storage buffer, exactly AT the
        // floor; nothing further fits in this layout).
        { binding: 9, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } }
      ]
    });
    var layout = dev.createPipelineLayout({ bindGroupLayouts: [bgl] });
    instance.g2pPipe = {};
    queuePipeline(instance, instance.g2pPipe, 'gather', {
      label: 'liquid.g2pGather',
      layout: layout,
      compute: {
        // v14.26 — the SimParams struct + its binding (7) so the gather
        // reads the live motion-scale / damping / aeration constants.
        module: dev.createShaderModule({
          code: toyNativeShader(instance, WGSL_G2P_PRELUDE + WGSL_SIM_PARAMS + simBind(7) +
                WGSL_G2P_GATHER)
        }),
        entryPoint: 'main'
      }
    });
    instance.g2pBG = dev.createBindGroup({
      label: 'liquid.g2pBG',
      layout: bgl,
      entries: [
        { binding: 0, resource: { buffer: instance.paramsBuf } },
        { binding: 1, resource: { buffer: instance.buf.pos } },
        { binding: 2, resource: { buffer: instance.buf.affine } },
        { binding: 3, resource: { buffer: instance.buf.aux } },
        { binding: 4, resource: { buffer: instance.buf.flag } },
        { binding: 5, resource: { buffer: instance.buf.cellVelX } },
        { binding: 6, resource: { buffer: instance.buf.cellVelY } },
        { binding: 7, resource: { buffer: instance.simParamsBuf } },
        { binding: 8, resource: { buffer: instance.buf.cellHeat } },  // v25.56 bath
        { binding: 9, resource: { buffer: instance.buf.calmCell } }   // v26.63 calm field
      ]
    });
    // Machine pressure may supply a consistent staggered gather. Keep all
    // nongather particle updates and collision rollback in the native kernel.
    // This factory allocates nothing until the opt-in model calls it.
    instance.createPressureGatherPipeline = function (options) {
      if (!options || typeof options.gather !== 'string' || !options.gather.trim()) {
        throw new Error('Machine velocity gather source is required.');
      }
      var extra = options.bindings || [];
      if (!Array.isArray(extra)) throw new Error('Machine gather bindings must be an array.');
      var storageCount = 8;
      extra.forEach(function (entry) {
        if (!entry || !entry.buffer || ['uniform', 'storage', 'read-only-storage'].indexOf(entry.type) < 0) {
          throw new Error('Invalid machine gather binding.');
        }
        if (entry.type !== 'uniform') storageCount++;
      });
      if (storageCount > dev.limits.maxStorageBuffersPerShaderStage) {
        throw new Error('Machine gather exceeds the storage-buffer limit.');
      }
      var types = ['uniform', 'storage', 'storage', 'storage', 'storage',
        'read-only-storage', 'read-only-storage', 'uniform', 'storage', 'read-only-storage'];
      var entries = types.map(function (type, binding) {
        return {binding:binding, visibility:GPUShaderStage.COMPUTE, buffer:{type:type}};
      });
      extra.forEach(function (entry, i) {
        entries.push({binding:10 + i, visibility:GPUShaderStage.COMPUTE, buffer:{type:entry.type}});
      });
      var customBgl = dev.createBindGroupLayout({label:'liquid.machineGatherBGL', entries:entries});
      var customLayout = dev.createPipelineLayout({bindGroupLayouts:[customBgl]});
      var start = WGSL_G2P_GATHER.indexOf('  // --- Awake gather');
      var end = WGSL_G2P_GATHER.indexOf('  // v25.56 BATH B1: gather', start);
      if (start < 0 || end <= start) throw new Error('Native velocity gather markers differ.');
      var gatherSource = options.gather;
      if (options.waterOnly === true) {
        // Retain the native summation for every other material. Each branch
        // exports only the six values used by the unchanged update below.
        var exports = 'machineGatherValues = array<f32, 6>(vx, vy, gv00, gv01, gv10, gv11);';
        gatherSource = '  let machineWaterGather = ((fl & 3u) | ((fl >> 4u) & 4u)) == 0u;\n' +
          '  var machineGatherValues : array<f32, 6>;\n' +
          '  if (machineWaterGather) {\n' + options.gather + '\n' + exports + '\n' +
          '  } else {\n' + WGSL_G2P_GATHER.slice(start, end) + '\n' + exports + '\n' +
          '  }\n' + ['vx', 'vy', 'gv00', 'gv01', 'gv10', 'gv11'].map(function (name, index) {
            return '  var ' + name + ' : f32 = machineGatherValues[' + index + '];';
          }).join('\n');
      }
      var customSource = WGSL_G2P_GATHER.slice(0, start) + gatherSource + '\n' + WGSL_G2P_GATHER.slice(end);
      if (options.preserveGatherVelocity === true) {
        if (options.waterOnly !== true) throw new Error('Physical gather transport requires the water-only factory.');
        var transport = '  vx = npx - lx;\n  vy = npy - ly;';
        if (customSource.split(transport).length !== 2) throw new Error('Native transport suffix marker differs.');
        // Position rounding is not a physical impulse. Retain the gathered
        // velocity on unclamped axes, while preserving the existing response
        // for a real world-bound clamp and for all other materials.
        customSource = customSource.replace(transport,
          '  if (!machineWaterGather || lx + vx < minX || lx + vx > maxX ||\n' +
          '      (lx <= minX && vx < 0.0) || (lx >= maxX && vx > 0.0)) { vx = npx - lx; }\n' +
          '  if (!machineWaterGather || ly + vy < minY || ly + vy > maxY ||\n' +
          '      (ly <= minY && vy < 0.0) || (ly >= maxY && vy > 0.0)) { vy = npy - ly; }');
      }
      if (options.preserveWorldPosition === true) {
        if (options.waterOnly !== true || options.preserveGatherVelocity !== true)
          throw new Error('World position transport requires the physical water-only gather.');
        var positionWrite = '  pos[i] = vec4<f32>(npx * CELL, npy * CELL, newVX, newVY);';
        if (customSource.split(positionWrite).length !== 2)
          throw new Error('Native position transport marker differs.');
        // An idle physical parcel must keep its world position. Avoid the
        // cell-coordinate round trip, retaining the existing world bounds.
        customSource = customSource.replace(positionWrite,
          '  var machinePosition = vec2<f32>(npx * CELL, npy * CELL);\n' +
          '  if (machineWaterGather) { machinePosition = clamp(pp.xy + vec2<f32>(vx, vy) * CELL,\n' +
          '    vec2<f32>(minX, minY) * CELL, vec2<f32>(maxX, maxY) * CELL); }\n' +
          '  pos[i] = vec4<f32>(machinePosition, newVX, newVY);');
      }
      if (options.afterAffine) {
        var affineEnd = '  let oil = ((fl & 3u) | ((fl >> 4u) & 4u)) == 1u;';
        if (customSource.indexOf(affineEnd) < 0) throw new Error('Native affine update marker differs.');
        var afterAffine = options.waterOnly === true
          ? '  if (machineWaterGather) {\n' + options.afterAffine + '\n  }'
          : options.afterAffine;
        customSource = customSource.replace(affineEnd, afterAffine + '\n' + affineEnd);
      }
      var module = dev.createShaderModule({label:'liquid.machineGather',
        code:toyNativeShader(instance, WGSL_G2P_PRELUDE + WGSL_SIM_PARAMS + simBind(7) + (options.declarations || '') + '\n' + customSource)});
      var bound = [instance.paramsBuf, instance.buf.pos, instance.buf.affine, instance.buf.aux,
        instance.buf.flag, instance.buf.cellVelX, instance.buf.cellVelY, instance.simParamsBuf,
        instance.buf.cellHeat, instance.buf.calmCell];
      extra.forEach(function (entry) { bound.push(entry.buffer); });
      return {module:module,
        pipeline:dev.createComputePipeline({label:'liquid.machineGather', layout:customLayout,
          compute:{module:module, entryPoint:'main'}}),
        bindGroup:dev.createBindGroup({label:'liquid.machineGatherBG', layout:customBgl,
          entries:bound.map(function (buffer, binding) { return {binding:binding, resource:{buffer:buffer}}; })})};
    };
    instance.g2pReady = true;
  }

  /* ---- Stage 6 — collide pipeline + bind group -----------------------
   * One bind-group layout (the Params uniform + 4 storage buffers): pos is
   * read_write (the kernel reads the g2p-output position and writes the
   * collision-resolved one), aux is read_write (reads the g2p-stashed
   * pre-step position from .zw, may bump aeration .y), flag + terrainMask
   * are read-only. 4 storage bindings stay within the 8-buffer WebGPU
   * floor, so — like the Stage-5 G2P layout — no extra device-limit check
   * is needed. Gated on g2pReady: collide runs straight after g2p and
   * relies on the pre-step position g2p stashes into aux.zw.
   * -------------------------------------------------------------------- */
  function buildCollidePipelines(instance) {
    if (!instance.g2pReady) {
      try { console.log('LiquidWGPU Stage 6: G2P unavailable — collide kernel skipped, CPU solver stays.'); } catch (_) {}
      return;
    }
    var dev = instance.device;
    var bglEntries = [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        // Stage 8 — the GameParams uniform (binding 5) for the miner test.
        { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        // v14.26 — the SimParams uniform (binding 6) for live terrain bounce.
        { binding: 6, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 7, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 8, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } }
      ];
    var bgl = dev.createBindGroupLayout({label:'liquid.collideBGL',entries:bglEntries});
    var layout = dev.createPipelineLayout({ bindGroupLayouts: [bgl] });
    if (instance.curveBoundary) {
      var curveBGL=dev.createBindGroupLayout({label:'liquid.curveCollisionBGL',entries:bglEntries.concat(
        instance.curveBoundary.uniformLayouts ? instance.curveBoundary.uniformLayouts(15) :
        [{binding:15,visibility:GPUShaderStage.COMPUTE,buffer:{type:'uniform'}}])});
      var curveCode=instance.curveBoundary.specialize(WGSL_GAME_PARAMS+WGSL_COLLIDE_PRELUDE+
        WGSL_GUEST_GEOMETRY+WGSL_SIM_PARAMS+simBind(6)+WGSL_COLLIDE,15);
      queuePipeline(instance, instance, 'curveCollision', {label:'liquid.curveCollision',
        layout:dev.createPipelineLayout({bindGroupLayouts:[curveBGL]}),
        compute:{module:dev.createShaderModule({code:curveCode}),entryPoint:'main'}});
      instance.curveCollisionBGs=instance.gameParamsBufs.map(function(gameBuffer,slot){
        var resources=[instance.paramsBuf,instance.buf.pos,instance.buf.aux,instance.buf.flag,
          instance.buf.terrainMask,gameBuffer,instance.simParamsBuf,instance.buf.snowFallbackCount,instance.buf.snowFallbackIndices];
        var entries=resources.map(function(buffer,binding){return {binding:binding,resource:{buffer:buffer}};});
        entries.push.apply(entries,instance.curveBoundary.uniformBindings ? instance.curveBoundary.uniformBindings(15,slot) :
          [{binding:15,resource:{buffer:instance.curveBoundary.buffers[slot]}}]);
        return dev.createBindGroup({layout:curveBGL,entries:entries});
      });
    }
    var liquidCacheEntry={binding:13,visibility:GPUShaderStage.COMPUTE,buffer:{type:'storage'}};
    var liquidEntries = bglEntries.concat([{binding:9,visibility:GPUShaderStage.COMPUTE,buffer:{type:'storage'}},liquidCacheEntry]);
    var liquidFallbackEntries=bglEntries.concat([liquidCacheEntry]);
    var toyContactSlots=instance.toyNativeFactory && typeof instance.toyNativeFactory.createCollisionSlots==='function'
      ? instance.toyNativeFactory.createCollisionSlots(instance) : null;
    if (toyContactSlots) {
      var toyContactEntry={binding:14,visibility:GPUShaderStage.COMPUTE,buffer:{type:'storage'}};
      liquidEntries.push(toyContactEntry);liquidFallbackEntries.push(toyContactEntry);
    }
    var liquidFallbackBGL=dev.createBindGroupLayout({label:'liquid.cachedFallbackBGL',entries:liquidFallbackEntries});
    var liquidFallbackLayout=dev.createPipelineLayout({bindGroupLayouts:[liquidFallbackBGL]});
    var liquidBGL = dev.createBindGroupLayout({label:'liquid.primaryBGL',entries:liquidEntries});
    var liquidLayout = dev.createPipelineLayout({bindGroupLayouts:[liquidBGL]});
    instance.liquidEscapeWide = !instance.toyNativeFactory;
    var liquidModule = dev.createShaderModule({code:toyNativeShader(instance, WGSL_GAME_PARAMS+WGSL_COLLIDE_PRELUDE+
      WGSL_GUEST_GEOMETRY+WGSL_SIM_PARAMS+simBind(6)+(instance.liquidEscapeWide ? liquidGameCollide() : WGSL_LIQUID_COLLIDE))});
    instance.collidePipe = {};
    queuePipeline(instance, instance.collidePipe, 'collide', {
      label: 'liquid.collideMove',
      layout: liquidLayout,
      compute: {
        // Stage 8 — WGSL_GAME_PARAMS prepended: the collide prelude's
        // binding-5 decl references the GameParams struct, and the
        // miner test in WGSL_COLLIDE reads its player lane + the miner
        // silhouette consts. v14.26 — the SimParams struct + its binding
        // (6) so WGSL_COLLIDE can read the live per-fluid restitution.
        module: liquidModule,
        entryPoint: 'main'
      }
    });
    // Machine mode may replace only the static terrain response. The factory
    // allocates nothing until called; the default shaders and pipeline stay
    // intact. Guest collision and its fallback use the existing source.
    instance.createTerrainCollisionPipeline = function (terrainResponse, options) {
      if (typeof terrainResponse !== 'string' || !terrainResponse.trim())
        throw new Error('A terrain collision response is required.');
      var start = WGSL_LIQUID_COLLIDE.indexOf('  var moveHit = false;');
      var end = WGSL_LIQUID_COLLIDE.indexOf('  // Preserve the terrain-resolved state.', start);
      if (start < 0 || end <= start) throw new Error('Terrain collision source boundaries are unavailable.');
      var response = terrainResponse;
      if (options && options.waterOnly === true) {
        response = '  if (material == 0u) {\n' + terrainResponse + '\n  } else {\n' +
          WGSL_LIQUID_COLLIDE.slice(start, end) + '\n  }';
      }
      var source = WGSL_LIQUID_COLLIDE.slice(0, start) + response + '\n' + WGSL_LIQUID_COLLIDE.slice(end);
      var pointWater = options && options.pointWater === true;
      if (pointWater) {
        // The pressure domain uses mass points, including the narrow gap
        // between a soft body and a wall. Match that footprint in both the
        // primary collision and its compact fallback.
        var radius = '  let r = COLLIDE_RADIUS;';
        if (source.split(radius).length !== 3) throw new Error('Machine contact radius markers differ.');
        source = source.replaceAll(radius, '  let r = select(COLLIDE_RADIUS, 0.0, ((fl & 3u) | ((fl >> 4u) & 4u)) == 0u);');
        ['gnx', 'gny', 'ddx / dl', 'ddy / dl'].forEach(function (normal) {
          source = source.replaceAll(normal + ' * 0.5', normal + ' * select(0.5, 0.0001, material == 0u)');
        });
      }
      if (pointWater) {
        var localSearch = `    if (!canProject && material == 0u) {
      // A blocked closest point does not make the entire guest edge
      // inaccessible. Search the nearby edge before a distant union exit.
      var localD2=1e9;var localPoint=vec2<f32>(x,y);var localVelocity=vec2<f32>(vx,vy);
      var localDestination=localPoint;var localNormal=vec2<f32>(0.0,-1.0);
      for(var gi=0;gi<${GS_MAX_GUESTS};gi=gi+1){
        if((guestInsideMask & (1u << u32(gi)))==0u){continue;}
        let count=i32(gameP.guests[gi*2+1].y);let base=gi*${GS_RING};
        for(var edge=0;edge<count;edge=edge+1){
          let a=gameP.guestPts[base+edge];let b=gameP.guestPts[base+(edge+1)%count];
          let subdivisions=max(1u,u32(ceil(length(b.xy-a.xy))));
          let edgeVector=b.xy-a.xy;let edgeLength2=max(dot(edgeVector,edgeVector),1e-8);
          let nearest=clamp(dot(vec2<f32>(x,y)-a.xy,edgeVector)/edgeLength2,0.0,1.0);
          let first=i32(round(nearest*f32(subdivisions)));
          let minimumDistance2=dot(mix(a.xy,b.xy,nearest)-vec2<f32>(x,y),mix(a.xy,b.xy,nearest)-vec2<f32>(x,y));
          // Visit both sides of the closest sample in one ordered loop.
          for(var ordinal=0u;ordinal<=subdivisions*2u;ordinal=ordinal+1u){
            let offset=(ordinal+1u)/2u;
            let along=max(0.0,f32(offset)-0.5)/f32(subdivisions);
            if(minimumDistance2+along*along*edgeLength2>=localD2){break;}
            let sample=first+select(-i32(offset),i32(offset),(ordinal&1u)==0u);
            if(sample<0 || sample>i32(subdivisions)){continue;}
              let t=f32(sample)/f32(subdivisions);let q=mix(a.xy,b.xy,t);let delta=q-vec2<f32>(x,y);
              let d2=dot(delta,delta);if(d2<1e-6 || d2>=localD2){continue;}
              // Offset along the edge normal, not a nearly tangent correction.
              // Keep the clearance representable at the apparatus coordinates.
              var normal=normalize(vec2<f32>(-edgeVector.y,edgeVector.x));
              if(dot(normal,delta)<0.0){normal=-normal;}
              let clearance=max(0.0001,max(abs(q.x),abs(q.y))*0.0000005);
              let destination=q+normal*clearance;
              if(solidRing(destination.x,destination.y,r) || guestAnyContainsPoint(destination.x,destination.y) ||
                !machinePointExitClear(vec2<f32>(x,y),destination,r)){continue;}
              localD2=d2;localPoint=q;localVelocity=mix(a.zw,b.zw,t);
              localDestination=destination;localNormal=normal;
          }
        }
      }
      if(localD2<1e9){
        gD2=localD2;gPX=localPoint.x;gPY=localPoint.y;gFVX=localVelocity.x;gFVY=localVelocity.y;
        gdep=sqrt(gD2);gnx=localNormal.x;gny=localNormal.y;
        gtx=localDestination.x;gty=localDestination.y;canProject=true;
      }
    }
`;
        var localMarker = "    if (!canProject) {\n      // The nearest face is either internal to the union or blocked by";
        if (source.split(localMarker).length !== 2) throw new Error("Machine local contact marker differs.");
        source = source.replace(localMarker, localSearch + localMarker);
        source += `
fn machinePointSegmentClear(a:vec2<f32>,b:vec2<f32>,r:f32)->bool {
  let count=max(1u,u32(ceil(length(b-a))));
  for(var step=1u;step<=count;step=step+1u){
    let p=mix(a,b,f32(step)/f32(count));
    if(solidRing(p.x,p.y,r)){return false;}
  }
  return true;
}
fn machinePointExitClear(a:vec2<f32>,b:vec2<f32>,r:f32)->bool {
  if(machinePointSegmentClear(a,b,r)){return true;}
  if(abs(b.x-a.x)+abs(b.y-a.y)>2.0*gp.worldTile){return false;}
  // A short correction can follow two clear wall faces around a corner.
  // Test each segment so the particle cannot cross the solid corner itself.
  let horizontal=vec2<f32>(b.x,a.y);
  if(machinePointSegmentClear(a,horizontal,r) && machinePointSegmentClear(horizontal,b,r)){return true;}
  let vertical=vec2<f32>(a.x,b.y);
  return machinePointSegmentClear(a,vertical,r) && machinePointSegmentClear(vertical,b,r);
}
`;

      }
      var customGuestSkin = options && options.guestSkinTolerance !== undefined;
      if (customGuestSkin) {
        var tolerance = options.guestSkinTolerance;
        if (!Number.isFinite(tolerance) || tolerance < 0 || tolerance > 1.5) {
          throw new Error('Machine guest skin tolerance must be between zero and 1.5 pixels.');
        }
        var condition = 'if (gdep > select(1.5, 0.0, guestSoft)) {';
        if (source.split(condition).length !== 3) throw new Error('Native primary and fallback guest skin markers differ.');
        source = source.replaceAll(condition, 'if (gdep > select(' + tolerance.toFixed(6) + ', 0.0, guestSoft)) {');
      }
      var module = dev.createShaderModule({label:'liquid.machineTerrain',code:toyNativeShader(instance, WGSL_GAME_PARAMS+
        WGSL_COLLIDE_PRELUDE+WGSL_GUEST_GEOMETRY+WGSL_SIM_PARAMS+simBind(6)+source)});
      return {module:module,pipeline:dev.createComputePipeline({label:'liquid.machineCollide',
        layout:liquidLayout,compute:{module:module,entryPoint:'main'}}),
        fallbackPipeline:customGuestSkin || pointWater ? dev.createComputePipeline({label:'liquid.machineFallback',
          layout:liquidFallbackLayout,compute:{module:module,entryPoint:'liquidCompactFallback'}}) : null};
    };
    queuePipeline(instance, instance.collidePipe, 'liquidResetFallback', {label:'liquid.resetFallback',layout:liquidLayout,compute:{module:liquidModule,entryPoint:'resetLiquidFallback'}});
    queuePipeline(instance, instance.collidePipe, 'liquidFallback', {label:'liquid.fallback',layout:liquidFallbackLayout,compute:{module:liquidModule,entryPoint:instance.liquidEscapeWide ? 'liquidEscape' : 'liquidCompactFallback'}});
    var snowEntries = bglEntries.slice();
    snowEntries.push({binding:9,visibility:GPUShaderStage.COMPUTE,buffer:{type:'storage'}});
    snowEntries.push({binding:10,visibility:GPUShaderStage.COMPUTE,buffer:{type:'storage'}},{binding:11,visibility:GPUShaderStage.COMPUTE,buffer:{type:'storage'}});
    var cacheEntry={binding:13,visibility:GPUShaderStage.COMPUTE,buffer:{type:'storage'}};
    var guestBGL = dev.createBindGroupLayout({label:'snow.guestBGL',entries:snowEntries.concat([cacheEntry])});
    var fallbackBGL=dev.createBindGroupLayout({label:'snow.cachedFallbackBGL',entries:bglEntries.concat([cacheEntry])});
    var fallbackLayout=dev.createPipelineLayout({bindGroupLayouts:[fallbackBGL]});
    var guestLayout = dev.createPipelineLayout({bindGroupLayouts:[guestBGL]});
    var terrainEntries = snowEntries.concat([{binding:12,visibility:GPUShaderStage.COMPUTE,buffer:{type:'storage'}}]);
    var snowBGL = dev.createBindGroupLayout({label:'snow.primaryBGL',entries:terrainEntries});
    var snowLayout = dev.createPipelineLayout({bindGroupLayouts:[snowBGL]});
    var snowModule = dev.createShaderModule({code:WGSL_GAME_PARAMS+WGSL_COLLIDE_PRELUDE+WGSL_GUEST_GEOMETRY+WGSL_SIM_PARAMS+simBind(6)+WGSL_SNOW_COLLIDE});
    queuePipeline(instance, instance.collidePipe, 'snow', {label:'snow.collide',layout:snowLayout,compute:{module:snowModule,entryPoint:'main'}});
    queuePipeline(instance, instance.collidePipe, 'snowResetFallback', {label:'snow.resetFallback',layout:snowLayout,compute:{module:snowModule,entryPoint:'resetSnowFallback'}});
    queuePipeline(instance, instance.collidePipe, 'snowFallback', {label:'snow.fallback',layout:fallbackLayout,compute:{module:snowModule,entryPoint:'snowFallback'}});
    queuePipeline(instance, instance.collidePipe, 'snowGuestPrimary', {label:'snow.guestPrimary',layout:guestLayout,compute:{module:snowModule,entryPoint:'snowGuestPrimary'}});
    // Intermediate grain passes resolve terrain, rig, world bounds and the
    // bath bowl with this kernel; resident skins are resolved once per grain
    // tick, after its final contact (see runFrame).
    var snowTerrainSource = WGSL_SNOW_COLLIDE.replace(snowTerrainQueue, '');
    if (snowTerrainSource === WGSL_SNOW_COLLIDE) throw new Error('snow terrain-only kernel unavailable');
    queuePipeline(instance, instance.collidePipe, 'snowTerrain', {label:'snow.collideTerrain',layout:snowLayout,compute:{module:dev.createShaderModule({code:WGSL_GAME_PARAMS+WGSL_COLLIDE_PRELUDE+WGSL_GUEST_GEOMETRY+WGSL_SIM_PARAMS+simBind(6)+snowTerrainSource}),entryPoint:'main'}});
    instance.collideBGs = [];
    for (var cbs = 0; cbs < frameSlots(instance); cbs++) {
      instance.collideBGs.push(dev.createBindGroup({
        label: 'liquid.collideBG.' + cbs,
        layout: bgl,
        entries: [
          { binding: 0, resource: { buffer: instance.paramsBuf } },
          { binding: 1, resource: { buffer: instance.buf.pos } },
          { binding: 2, resource: { buffer: instance.buf.aux } },
          { binding: 3, resource: { buffer: instance.buf.flag } },
          { binding: 4, resource: { buffer: instance.buf.terrainMask } },
          { binding: 5, resource: { buffer: instance.gameParamsBufs[cbs] } },
          { binding: 6, resource: { buffer: instance.simParamsBuf } },
          { binding: 7, resource: { buffer: instance.buf.snowFallbackCount } },
          { binding: 8, resource: { buffer: instance.buf.snowFallbackIndices } }
        ]
      }));
    }
    instance.liquidPrimaryBGs = instance.collideBGs.map(function(bg,slot){
      var entries=[
        {binding:0,resource:{buffer:instance.paramsBuf}},
        {binding:1,resource:{buffer:instance.buf.pos}},
        {binding:2,resource:{buffer:instance.buf.aux}},
        {binding:3,resource:{buffer:instance.buf.flag}},
        {binding:4,resource:{buffer:instance.buf.terrainMask}},
        {binding:5,resource:{buffer:instance.gameParamsBufs[slot]}},
        {binding:6,resource:{buffer:instance.simParamsBuf}},
        {binding:7,resource:{buffer:instance.buf.snowFallbackCount}},
        {binding:8,resource:{buffer:instance.buf.snowFallbackIndices}},
        {binding:9,resource:{buffer:instance.buf.snowFallbackDispatch}},
        {binding:13,resource:{buffer:instance.buf.snowFallbackPrimary}}
      ];
      if (toyContactSlots) entries.push({binding:14,resource:{buffer:toyContactSlots}});
      return dev.createBindGroup({label:'liquid.primaryBG.'+slot,layout:liquidBGL,entries:entries});
    });
    instance.liquidFallbackBGs=instance.collideBGs.map(function(bg,slot){
      var buffers=[instance.paramsBuf,instance.buf.pos,instance.buf.aux,instance.buf.flag,instance.buf.terrainMask,instance.gameParamsBufs[slot],instance.simParamsBuf,instance.buf.snowFallbackCount,instance.buf.snowFallbackIndices];
      var entries=buffers.map(function(buffer,binding){return {binding:binding,resource:{buffer:buffer}};});
      entries.push({binding:13,resource:{buffer:instance.buf.snowFallbackPrimary}});
      if (toyContactSlots) entries.push({binding:14,resource:{buffer:toyContactSlots}});
      return dev.createBindGroup({label:'liquid.cachedFallbackBG.'+slot,layout:liquidFallbackBGL,entries:entries});
    });
    instance.snowPrimaryBGs = instance.collideBGs.map(function(bg,slot){
      var entries = [
        {binding:0,resource:{buffer:instance.paramsBuf}},
        {binding:1,resource:{buffer:instance.buf.pos}},
        {binding:2,resource:{buffer:instance.buf.aux}},
        {binding:3,resource:{buffer:instance.buf.flag}},
        {binding:4,resource:{buffer:instance.buf.terrainMask}},
        {binding:5,resource:{buffer:instance.gameParamsBufs[slot]}},
        {binding:6,resource:{buffer:instance.simParamsBuf}},
        {binding:7,resource:{buffer:instance.buf.snowFallbackCount}},
        {binding:8,resource:{buffer:instance.buf.snowFallbackIndices}},
        {binding:9,resource:{buffer:instance.buf.snowFallbackDispatch}},
        {binding:10,resource:{buffer:instance.buf.snowGuestCount}},
        {binding:11,resource:{buffer:instance.buf.snowGuestIndices}},
        {binding:12,resource:{buffer:instance.buf.snowGuestDispatch}}
      ];
      return dev.createBindGroup({label:'snow.primaryBG.'+slot,layout:snowBGL,entries:entries});
    });
    instance.snowGuestBGs = instance.collideBGs.map(function(bg,slot){
      var entries = [
        {binding:0,resource:{buffer:instance.paramsBuf}},
        {binding:1,resource:{buffer:instance.buf.pos}},
        {binding:2,resource:{buffer:instance.buf.aux}},
        {binding:3,resource:{buffer:instance.buf.flag}},
        {binding:4,resource:{buffer:instance.buf.terrainMask}},
        {binding:5,resource:{buffer:instance.gameParamsBufs[slot]}},
        {binding:6,resource:{buffer:instance.simParamsBuf}},
        {binding:7,resource:{buffer:instance.buf.snowFallbackCount}},
        {binding:8,resource:{buffer:instance.buf.snowFallbackIndices}},
        {binding:9,resource:{buffer:instance.buf.snowFallbackDispatch}},
        {binding:10,resource:{buffer:instance.buf.snowGuestCount}},
        {binding:11,resource:{buffer:instance.buf.snowGuestIndices}},
        {binding:13,resource:{buffer:instance.buf.snowFallbackPrimary}}
      ];
      return dev.createBindGroup({label:'snow.guestBG.'+slot,layout:guestBGL,entries:entries});
    });
    instance.snowFallbackBGs=instance.collideBGs.map(function(bg,slot){
      var buffers=[instance.paramsBuf,instance.buf.pos,instance.buf.aux,instance.buf.flag,instance.buf.terrainMask,instance.gameParamsBufs[slot],instance.simParamsBuf,instance.buf.snowFallbackCount,instance.buf.snowFallbackIndices];
      var entries=buffers.map(function(buffer,binding){return {binding:binding,resource:{buffer:buffer}};});
      entries.push({binding:13,resource:{buffer:instance.buf.snowFallbackPrimary}});
      return dev.createBindGroup({label:'snow.cachedFallbackBG.'+slot,layout:fallbackBGL,entries:entries});
    });
    instance.collideBG = instance.collideBGs[0];
    instance.collideReady = true;

    // v24.185 — min-separation (anti-clump) pipeline. Reuses the count-sort grid
    // (cellCount/cellStart/sortedIdx) built by buildGrid + pos (rw) + aux/flag.
    // Wrapped so a build failure leaves declumpReady false and the sim runs
    // exactly as before (the pass is simply skipped).
    try {
      var dclBGL = dev.createBindGroupLayout({
        label: 'liquid.declumpBGL',
        entries: [
          { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
          { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
          { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
          { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
          { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
          { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
          { binding: 6, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
          { binding: 7, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } }
        ]
      });
      queuePipeline(instance, instance, 'declumpPipe', {
        label: 'liquid.declump',
        layout: dev.createPipelineLayout({ bindGroupLayouts: [dclBGL] }),
        compute: { module: dev.createShaderModule({ code: toyNativeShader(instance, WGSL_DECLUMP) }), entryPoint: 'main' }
      }, 'declumpReady');
      instance.declumpBG = dev.createBindGroup({
        label: 'liquid.declumpBG',
        layout: dclBGL,
        entries: [
          { binding: 0, resource: { buffer: instance.paramsBuf } },
          { binding: 1, resource: { buffer: instance.buf.pos } },
          { binding: 2, resource: { buffer: instance.buf.aux } },
          { binding: 3, resource: { buffer: instance.buf.flag } },
          { binding: 4, resource: { buffer: instance.buf.cellCount } },
          { binding: 5, resource: { buffer: instance.buf.cellStart } },
          { binding: 6, resource: { buffer: instance.buf.sortedIdx } },
          { binding: 7, resource: { buffer: instance.buf.terrainMask } }
        ]
      });
      instance.declumpReady = true;
    } catch (e) {
      instance.declumpReady = false;
      try { console.log('LiquidWGPU declump: pipeline build failed — ' + ((e && e.message) || e)); } catch (_) {}
    }
    if (instance.particleRegularization) buildWaterRegularization(instance);
  }

  /* Run the Stage-5 G2P gather in one command encoder. One kernel — one
   * thread per particle, no clear/normalize passes (G2P only reads the
   * cell velocity + writes particle state). Assumes runGrid2() already
   * resolved cellVelX/cellVelY for the current grid. */
  function runG2P(instance) {
    if (!instance.g2pReady) return;
    var g = instance.grid;
    if (!g || g.cells <= 0) return;
    var count = instance.uploadedCount | 0;
    if (count <= 0) return;
    var dev = instance.device;
    // v14.26 — refresh the live physics uniform before the G2P gather
    // reads it (motion scale / damping / aeration feel).
    writeSimParams(instance);
    var enc = liquidEncoder(instance, 'liquid.runG2P');
    var cp = enc.beginComputePass({ label: 'liquid.g2p' });
    var pressureGather = instance.pressureModel && instance.pressureModel.enabled &&
      instance.pressureModel.gatherPipeline && instance.pressureModel.gatherBindGroup;
    cp.setPipeline(pressureGather ? instance.pressureModel.gatherPipeline : instance.g2pPipe.gather);
    cp.setBindGroup(0, pressureGather ? instance.pressureModel.gatherBindGroup : instance.g2pBG);
    cp.dispatchWorkgroups(Math.max(1, Math.ceil(count / WG)));
    cp.end();
    liquidSubmit(instance, enc);
  }

  // Live diagnostics read only the existing queue lengths. The physical
  // fallback buffer is shared by water and snow, so copy its counter after
  // every eligible collision batch, before the next batch resets it.
  // No diagnostic resources, copies or mapping run until explicitly enabled.
  var LIQUID_DIAGNOSTICS_BYTES = 4096;
  var LIQUID_DIAGNOSTICS_INTERVAL_MS = 1000;
  function liquidDiagnosticsNow() { return performance.now(); }
  function stopLiquidDiagnostics(instance) {
    instance.diagnosticsGeneration++;
    instance.diagnosticsFrame = null;
    instance.diagnosticsPending = false;
    if (instance.diagnosticsBuffer) {
      try { instance.diagnosticsBuffer.unmap(); } catch (_) {}
      try { instance.diagnosticsBuffer.destroy(); } catch (_) {}
      instance.diagnosticsBuffer = null;
    }
  }
  function beginLiquidDiagnostics(instance) {
    var now = liquidDiagnosticsNow();
    if (instance.diagnosticsPending ||
        now - instance.diagnosticsLastAt < LIQUID_DIAGNOSTICS_INTERVAL_MS) return null;
    instance.diagnosticsLastAt = now;
    try {
      if (!instance.diagnosticsBuffer) {
        instance.diagnosticsBuffer = instance.device.createBuffer({
          label: 'liquid.diagnosticsQueues', size: LIQUID_DIAGNOSTICS_BYTES,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ
        });
      }
      var frameId = null;
      try { frameId = window.__sluicePerformance ? window.__sluicePerformance.frameId : null; } catch (_) {}
      return instance.diagnosticsFrame = { frameId: frameId, atMs: now,
        generation: instance.diagnosticsGeneration, buffer: instance.diagnosticsBuffer,
        kinds: [], collisionBatches: 0, snowCollisionBatches: 0,
        liquidCollisionBatches: 0, snowTerrainBatches: 0, partial: false };
    } catch (e) {
      instance.diagnosticsError = String((e && e.message) || e).slice(0, 240);
      return null;
    }
  }
  function captureLiquidDiagnosticsBatch(instance, enc, snowOnly, terrainOnly) {
    var sample = instance.diagnosticsFrame;
    sample.collisionBatches++;
    if (snowOnly && terrainOnly) { sample.snowTerrainBatches++; return; }
    if (snowOnly) sample.snowCollisionBatches++;
    else sample.liquidCollisionBatches++;
    if (sample.kinds.length * 8 >= LIQUID_DIAGNOSTICS_BYTES) {
      sample.partial = true;
      return;
    }
    var offset = sample.kinds.length * 8;
    try {
      if (snowOnly) enc.copyBufferToBuffer(instance.buf.snowGuestCount, 0, sample.buffer, offset, 4);
      enc.copyBufferToBuffer(instance.buf.snowFallbackCount, 0, sample.buffer, offset + 4, 4);
      sample.kinds.push(!!snowOnly);
    } catch (e) {
      sample.partial = true;
      instance.diagnosticsError = String((e && e.message) || e).slice(0, 240);
    }
  }
  function finishLiquidDiagnostics(instance, sample) {
    instance.diagnosticsFrame = null;
    instance.diagnosticsPending = true;
    function publish(words) {
      if (sample.generation !== instance.diagnosticsGeneration) return;
      var row = { frameId: sample.frameId, atMs: sample.atMs, completedAtMs: liquidDiagnosticsNow(),
        collisionBatches: sample.collisionBatches, snowCollisionBatches: sample.snowCollisionBatches,
        liquidCollisionBatches: sample.liquidCollisionBatches, snowTerrainBatches: sample.snowTerrainBatches,
        copiedBatches: sample.kinds.length, partial: sample.partial,
        snowGuestTotal: 0, snowGuestPeak: 0, snowFallbackTotal: 0, snowFallbackPeak: 0,
        liquidFallbackTotal: 0, liquidFallbackPeak: 0, copyBytes: 0 };
      for (var i = 0; i < sample.kinds.length; i++) {
        var fallback = words[i * 2 + 1];
        if (sample.kinds[i]) {
          var guest = words[i * 2];
          row.snowGuestTotal += guest; row.snowGuestPeak = Math.max(row.snowGuestPeak, guest);
          row.snowFallbackTotal += fallback; row.snowFallbackPeak = Math.max(row.snowFallbackPeak, fallback);
          row.copyBytes += 8;
        } else {
          row.liquidFallbackTotal += fallback;
          row.liquidFallbackPeak = Math.max(row.liquidFallbackPeak, fallback);
          row.copyBytes += 4;
        }
      }
      instance.diagnosticsLatest = row;
      instance.diagnosticsError = null;
      instance.diagnosticsPending = false;
    }
    if (!sample.kinds.length) { publish(null); return; }
    try {
      sample.buffer.mapAsync(GPUMapMode.READ, 0, sample.kinds.length * 8).then(function () {
        if (sample.generation !== instance.diagnosticsGeneration) return;
        try {
          publish(new Uint32Array(sample.buffer.getMappedRange(0, sample.kinds.length * 8)));
        } finally {
          sample.buffer.unmap();
        }
      }).catch(function (e) {
        if (sample.generation !== instance.diagnosticsGeneration) return;
        instance.diagnosticsPending = false;
        instance.diagnosticsError = String((e && e.message) || e).slice(0, 240);
      });
    } catch (e) {
      instance.diagnosticsPending = false;
      instance.diagnosticsError = String((e && e.message) || e).slice(0, 240);
    }
  }

  /* Run the Stage-6 collide kernel in one command encoder. One kernel —
   * one thread per particle; resolves terrain collision against the
   * uploaded terrainMask. Assumes runG2P() already wrote the new particle
   * positions + stashed the pre-step position into aux.zw, and that
   * computeTerrainBounds() + uploadTerrainMask() have pushed the tile rect
   * + mask. Chained as the final kernel of the per-frame step. */
  function runCollide(instance, substepSlot, snowOnly, grainPass, terrainOnly) {
    if (!instance.collideReady) { if (grainPass) grainPass.end(); return; }
    var count = instance.uploadedCount | 0;
    if (count <= 0) { if (grainPass) grainPass.end(); return; }
    var dev = instance.device;
    // v14.26 — refresh the live physics uniform before the collide kernel
    // reads the per-fluid terrain restitution (sp.coll).
    writeSimParams(instance);
    var enc = liquidEncoder(instance, 'liquid.runCollide');
    var cp = grainPass || enc.beginComputePass({ label: 'liquid.collide' });
    if (!snowOnly && instance.curveBoundary && instance.curveBoundary.active) {
      cp.setPipeline(instance.curveCollision);cp.setBindGroup(0,instance.curveCollisionBGs[substepSlot | 0]);
      cp.dispatchWorkgroups(Math.ceil(count/WG));cp.end();
      if (instance.diagnosticsFrame) captureLiquidDiagnosticsBatch(instance,enc,false,false);
      liquidSubmit(instance,enc);return;
    }
    var collideBG = instance.collideBGs && instance.collideBGs[substepSlot | 0];
    cp.setBindGroup(0, snowOnly ? instance.snowPrimaryBGs[substepSlot | 0] : instance.liquidPrimaryBGs[substepSlot | 0] || instance.liquidPrimaryBGs[0]);
    // Terrain-only snow has no queue reads or writes. The next queue batch resets.
    if (!snowOnly || !terrainOnly) {
      cp.setPipeline(snowOnly ? instance.collidePipe.snowResetFallback : instance.collidePipe.liquidResetFallback);
      cp.dispatchWorkgroups(1);
    }
    var machineCollision = !snowOnly && instance.pressureModel && instance.pressureModel.enabled
      ? instance.pressureModel.collisionPipeline : null;
    cp.setPipeline(snowOnly ? (terrainOnly ? instance.collidePipe.snowTerrain : instance.collidePipe.snow) : machineCollision || instance.collidePipe.collide);
    cp.dispatchWorkgroups(Math.max(1, Math.ceil(count / WG)));
    if (snowOnly && terrainOnly) {
      // No resident queue or fallback pass; keep contact motion tracking.
      if (grainPass && instance.snowTrackContactMotion) {
        cp.setPipeline(instance.snowGrainPipe.trackMotion); cp.setBindGroup(0, instance.snowGrainBG);
        cp.dispatchWorkgroups(Math.ceil(count / 256));
      }
      cp.end();
      if (instance.diagnosticsFrame) captureLiquidDiagnosticsBatch(instance, enc, true, true);
      liquidSubmit(instance, enc);
      return;
    }
    cp.end();
    if (snowOnly) {
      // Each particle can enter the guest queue once, then the fallback once.
      // Both queues fit count; their shaders reject unused lanes before access.
      cp = enc.beginComputePass({label:'snow.guestPrimary'});
      cp.setPipeline(instance.collidePipe.snowGuestPrimary);
      cp.setBindGroup(0,instance.snowGuestBGs[substepSlot | 0]);
      cp.dispatchWorkgroups(Math.ceil(count / 32));
      cp.end();
      cp = enc.beginComputePass({label:'snow.fallback'});
      cp.setPipeline(instance.collidePipe.snowFallback);
      cp.setBindGroup(0, instance.snowFallbackBGs[substepSlot | 0] || instance.snowFallbackBGs[0]);
      cp.dispatchWorkgroups(Math.ceil(count / 32));
      if(grainPass&&instance.snowTrackContactMotion){
        cp.setPipeline(instance.snowGrainPipe.trackMotion);cp.setBindGroup(0,instance.snowGrainBG);
        cp.dispatchWorkgroups(Math.ceil(count/256));
      }
      cp.end();
    }
    if (!snowOnly) {
      // Finish every queued liquid before snow or the next G2P stage can
      // reuse the queue and terrain-resolved particle state.
      // One possible entry per particle bounds this guarded dispatch by count.
      cp = enc.beginComputePass({label:'liquid.fallback'});
      var machineFallback = instance.pressureModel && instance.pressureModel.enabled
        ? instance.pressureModel.collisionFallbackPipeline : null;
      cp.setPipeline(machineFallback || instance.collidePipe.liquidFallback);
      cp.setBindGroup(0,instance.liquidFallbackBGs[substepSlot | 0] || instance.liquidFallbackBGs[0]);
      cp.dispatchWorkgroups(Math.ceil(count / (!machineFallback && instance.liquidEscapeWide ? 64 : 32)));
      cp.end();
    }
    if (instance.diagnosticsFrame) captureLiquidDiagnosticsBatch(instance, enc, !!snowOnly, false);
    liquidSubmit(instance, enc);
  }

  // v24.185 — min-separation (anti-clump) dispatch. Runs after buildGrid (fresh
  // grid) each substep; the kernel itself early-returns for all but over-dense
  // knot particles, so this is cheap on a calm pond. Skipped entirely when off.
  // The demo's pressure modes can leave aux.x at its seed density. More
  // generally APIC may align close water parcels into filaments while their
  // averaged grid density remains below the emergency knot threshold. Keep
  // the sampling distribution healthy with a small, terrain-aware Jacobi
  // correction. Read a snapshot so dispatch order cannot bias the spacing.
  // This opt-in changes positions only, preserving parcel mass and velocity.
  function buildWaterRegularization(instance) {
    var dev = instance.device;
    if (!instance.buf.waterSpacingBefore) instance.buf.waterSpacingBefore = dev.createBuffer({
      label: 'liquid.waterSpacingBefore', size: instance.maxParticles * 16,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
    });
    var source = WGSL_DECLUMP
      .replace('  let fl = flag[i];', '  let fl = flag[i];\n  if ((fl & 128u) != 0u) { return; }')
      .replace('@group(0) @binding(7) var<storage, read> terrainMask : array<u32>;',
        '@group(0) @binding(7) var<storage, read> terrainMask : array<u32>;\n' +
        '@group(0) @binding(8) var<storage, read> before : array<vec4<f32>>;')
      .replace('let dense = aux[i].x >= ODEN;',
        'let dense = ((fl & 3u) | ((fl >> 4u) & 4u)) == 0u || aux[i].x >= ODEN;')
      .replace('let p = pos[i].xy;', 'let p = before[i].xy;')
      .replace('mat4x2<f32>(pos[id4.x].xy, pos[id4.y].xy, pos[id4.z].xy, pos[id4.w].xy)',
        'mat4x2<f32>(before[id4.x].xy, before[id4.y].xy, before[id4.z].xy, before[id4.w].xy)')
      .replace('let near4 = ', 'let near4 = ((fl4 & vec4<u32>(128u)) == vec4<u32>(0u)) & ')
      .replace('  mv.x = clamp(mv.x, -CELL, CELL);\n  mv.y = clamp(mv.y, -CELL, CELL);',
        '  let travel = length(mv);\n  if (travel > DMIN * 0.25) { mv = mv * (DMIN * 0.25 / travel); }');
    var entries = [{ binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } }];
    var buffers = [instance.paramsBuf, instance.buf.pos, instance.buf.aux, instance.buf.flag,
      instance.buf.cellCount, instance.buf.cellStart, instance.buf.sortedIdx,
      instance.buf.terrainMask, instance.buf.waterSpacingBefore];
    for (var binding = 1; binding <= 8; binding++) entries.push({ binding: binding,
      visibility: GPUShaderStage.COMPUTE, buffer: { type: binding === 1 ? 'storage' : 'read-only-storage' } });
    var layout = dev.createBindGroupLayout({ label: 'liquid.waterSpacingBGL', entries: entries });
    queuePipeline(instance, instance, 'waterSpacingPipe', { label: 'liquid.waterSpacing',
      layout: dev.createPipelineLayout({ bindGroupLayouts: [layout] }),
      compute: { module: dev.createShaderModule({ code: toyNativeShader(instance, source) }), entryPoint: 'main' } });
    instance.waterSpacingBG = dev.createBindGroup({ label: 'liquid.waterSpacingBG', layout: layout,
      entries: buffers.map(function (buffer, index) { return { binding: index, resource: { buffer: buffer } }; }) });
  }

  /* ---- Lean steps ----
     Most of a water step is bookkeeping: which blocks are wet, which
     particle sits in which cell, whether any knots need spreading. None of
     it changes much from one step to the next, and on a phone every small
     GPU job costs about the same whatever its size. So one full step does
     the bookkeeping and the next five reuse it, or two at double step
     length. The motion itself is the same solver. Water moves at most
     LIQUID_MAX_VEL, two cells a step, and the full step marks blocks
     LEAN_REACH cells around each particle, so its marks still hold. The calm
     field, which only gates the rest brake, waits for the next full step. */
  function leanRun(instance) {
    if (!instance.leanSteps || instance.toyNativeExtension || instance.toyMembrane || instance.materialSlip ||
        instance.particleRegularization || (instance.pressureModel && instance.pressureModel.enabled) || !(LIQUID_MAX_VEL > 0)) return 0;
    var cells = Math.ceil(LIQUID_MAX_VEL * instance.stepDt / instance.cellSize);
    return Math.max(0, Math.min(instance.leanSteps, Math.floor((LEAN_REACH - 2) / cells) - 1));
  }
  // Zero what the last step wrote, in the blocks it marked.
  function runLeanClear(instance) {
    if (!useSparse(instance)) return; // The dense chain clears as it goes.
    var enc = liquidEncoder(instance, 'liquid.leanClear'), cp = enc.beginComputePass({ label: 'liquid.leanClear' });
    function run(pipeline, group) {
      cp.setPipeline(pipeline); cp.setBindGroup(0, group);
      dispatchBlocks(instance, cp);
    }
    run(instance.p2gPipe.clearSparse, instance.p2gBG);
    run(instance.grid2Pipe.clearGrid2Sparse, instance.gridUpdateBG);
    if (LIQUID_BATH_ON && instance.grid2Pipe.heatClearSparse) run(instance.grid2Pipe.heatClearSparse, instance.pressureBG);
    cp.end();
    liquidSubmit(instance, enc);
  }

  function runDeclump(instance) {
    if (!instance.declumpReady || !LIQUID_DECLUMP_ON) return;
    var count = instance.uploadedCount | 0;
    if (count <= 0) return;
    var dev = instance.device;
    var enc = liquidEncoder(instance, 'liquid.runDeclump');
    var regularize = instance.particleRegularization && instance.waterSpacingPipe;
    if (regularize) enc.copyBufferToBuffer(instance.buf.pos, 0, instance.buf.waterSpacingBefore, 0, count * 16);
    var cp = enc.beginComputePass({ label: 'liquid.declump' });
    cp.setPipeline(regularize ? instance.waterSpacingPipe : instance.declumpPipe);
    cp.setBindGroup(0, regularize ? instance.waterSpacingBG : instance.declumpBG);
    cp.dispatchWorkgroups(Math.max(1, Math.ceil(count / WG)));
    cp.end();
    liquidSubmit(instance, enc);
  }

  /* ---- Stage 7 — liquidWGPUCanvas + render pipeline ------------------
   * The CPU liquid renderer (drawLiquidsWebGL in sluice.js)
   * draws particles onto a sibling <canvas> (liquidGLCanvas) layered over
   * the main game canvas at z-index 4 — composited natively by the
   * browser, no cross-context blit. Stage 7's liquidWGPUCanvas is that
   * canvas's WebGPU twin: created + DOM-inserted identically, configured
   * with the preferred format + premultiplied alpha, and drawn by an
   * instanced soft-disc render pipeline reading the GPU particle buffers
   * directly (zero CPU readback). It REPLACES liquidGLCanvas at the same
   * z-layer once renderActive flips on at Stage 8.
   * -------------------------------------------------------------------- */
  // Bottom-HUD clip — mirrors the CPU liquidGLConsoleClipPath (a clean
  // 36-px bottom inset so liquid never bleeds through the game's console
  // HUD). v26.68: per-instance (opts.hudInset); the game keeps the 36 px
  // default, the toy passes 0. The toy has no bottom HUD, and the clip
  // silently hid every drop resting in the world's bottom 36 px (the
  // owner's "sliver at the bottom where I can't see the water": an 11k
  // particle pool along the falls scene's floor, simulated, invisible).
  function liquidWGPUClipPath(instance) {
    var inset = 36;
    if (instance && instance.hudInsetPx !== undefined) inset = instance.hudInsetPx;
    if (!inset) return 'none';
    return 'inset(0px 0px ' + inset + 'px 0px)';
  }

  // Position + CSS-size the render canvas over the main viewport. The
  // shader works in cam-relative device px, so the canvas covers the
  // main canvas 1:1 (left/top 0). view.viewW/viewH are the CSS px size;
  // they fall back to the device px size if the caller omits them.
  function liquidWGPUPositionDOM(instance, view) {
    var cv = instance.renderCanvas;
    if (!cv) return;
    var cssW = (view && view.viewW) || cv.width;
    var cssH = (view && view.viewH) || cv.height;
    cv.style.left   = '0';
    cv.style.top    = '0';
    cv.style.width  = cssW + 'px';
    cv.style.height = cssH + 'px';
    cv.style.clipPath = liquidWGPUClipPath(instance);
  }

  /* Build the Stage-7 render canvas + pipeline. Creates liquidWGPUCanvas
   * (a <canvas> with a webgpu context, sibling of the main game canvas at
   * z-index 4, exactly like liquidGLCanvas), the instanced soft-disc
   * render pipeline (reads pos/aux/flag as storage buffers in the vertex
   * shader), its bind group + the small RenderParams uniform. Gated on
   * buffersReady — the render pipeline binds buf.pos/aux/flag, so without
   * the Stage-1 particle buffers there is nothing to draw. Wrapped by the
   * caller so a WGSL compile failure leaves renderReady=false (the game
   * keeps the CPU renderer). create() supplies opts.mainCanvas so the
   * module can DOM-insert the sibling without reaching into the game IIFE;
   * if absent, the canvas is built detached (still drawable, just not
   * composited — the Stage-7 self-test does not need it on screen).
   */
  function buildRenderPipeline(instance) {
    if (!instance.buffersReady) {
      try { console.log('LiquidWGPU Stage 7: particle buffers unavailable — render pipeline skipped, CPU renderer stays.'); } catch (_) {}
      return;
    }
    if (typeof document === 'undefined') {
      try { console.log('LiquidWGPU Stage 7: no document — render pipeline skipped.'); } catch (_) {}
      return;
    }
    var dev = instance.device;

    // --- liquidWGPUCanvas — sibling of the main canvas, z-index 4 ---
    var main = instance.mainCanvas;
    var cv = document.createElement('canvas');
    // Match the main canvas device-pixel size (== how liquidGLCanvas is
    // sized). draw() resizes it to view.canvasW/H each frame anyway.
    cv.width  = (main && main.width)  || 1280;
    cv.height = (main && main.height) || 720;
    cv.style.cssText =
      'position:absolute;left:0;top:0;pointer-events:none;z-index:4;display:block;';
    var ctx = cv.getContext('webgpu');
    if (!ctx) {
      try { console.log('LiquidWGPU Stage 7: webgpu canvas context unavailable — render skipped.'); } catch (_) {}
      return;
    }
    var fmt = navigator.gpu.getPreferredCanvasFormat();
    ctx.configure({ device: dev, format: fmt, alphaMode: 'premultiplied' });
    if (main && main.parentElement) {
      main.parentElement.appendChild(cv);
    }
    instance.renderCanvas  = cv;
    instance.renderCtx     = ctx;
    instance.renderFormat  = fmt;

    // RenderParams: 48 appearance, 76 lamp, 24 reflection and 4 cutter lanes.
    // Particle-only shaders read just the prefix.
    instance.renderParamsBuf = dev.createBuffer({
      label: 'liquid.renderParams',
      size: 152 * 4,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
    });
    instance.renderParamsHost = new Float32Array(152);

    // --- render bind group layout: uniform + 3 read-only particle bufs --
    var renderEntries = [
        { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
        { binding: 3, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
        // v24.179 — grid params + per-cell counts for the field pass's
        // neighbour-count size gate (only WGSL_SURFACE_FIELD reads these; the
        // legacy-disc + dbg-dots shaders that share this layout ignore them).
        { binding: 4, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform' } },
        { binding: 5, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } }
      ];
    var bgl = dev.createBindGroupLayout({ label: 'liquid.renderBGL', entries: renderEntries });
    instance.terrainRenderBGL = dev.createBindGroupLayout({
      label: 'liquid.terrainRenderBGL',
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } }
      ]
    });
    instance.terrainRenderBuf = dev.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    instance.terrainRenderHost = new Float32Array(4);
    instance.terrainRenderSampler = dev.createSampler({ minFilter: 'linear', magFilter: 'linear' });
    var mod = dev.createShaderModule({ code: toyNativeShader(instance, WGSL_TERRAIN_RENDER + WGSL_RENDER) });
    queuePipeline(instance, instance, 'renderPipeline', {
      label: 'liquid.renderPipeline',
      layout: dev.createPipelineLayout({ bindGroupLayouts: [bgl, instance.terrainRenderBGL] }),
      vertex: { module: mod, entryPoint: 'vs' },
      fragment: {
        module: mod,
        entryPoint: 'fs',
        targets: [{
          format: fmt,
          // Straight alpha-over blend. The fragment outputs premultiplied
          // rgb (rgb*alpha) so the colour factor is `one`; this matches
          // the CPU GL renderer's SRC_ALPHA / ONE_MINUS_SRC_ALPHA over a
          // premultiplied-alpha context.
          blend: {
            color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
            alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }
          }
        }]
      },
      primitive: { topology: 'triangle-list' }
    }, 'renderReady');
    instance.renderBGL = bgl;
    instance.renderBG = dev.createBindGroup({
      label: 'liquid.renderBG',
      layout: bgl,
      entries: [
        { binding: 0, resource: { buffer: instance.renderParamsBuf } },
        { binding: 1, resource: { buffer: instance.buf.pos } },
        { binding: 2, resource: { buffer: instance.buf.aux } },
        { binding: 3, resource: { buffer: instance.buf.flag } },
        // v24.179 — grid params + cell counts for the field-pass size gate.
        { binding: 4, resource: { buffer: instance.paramsBuf } },
        { binding: 5, resource: { buffer: instance.buf.cellCount } }
      ]
    });
    instance.renderReady = true;

    // --- v24.160 PARTICLE PROOF dots pipeline (debug overlay) ---
    // Reuses the render bind group layout (bgl) + swapchain format (fmt).
    // Wrapped so a build failure never takes down the live renderer.
    try {
      var dotMod = dev.createShaderModule({ code: toyNativeShader(instance, WGSL_DBG_DOTS) });
      queuePipeline(instance, instance, 'dbgDotsPipeline', {
        label: 'liquid.dbgDots',
        layout: dev.createPipelineLayout({ bindGroupLayouts: [bgl] }),
        vertex: { module: dotMod, entryPoint: 'vs' },
        fragment: {
          module: dotMod,
          entryPoint: 'fs',
          targets: [{
            format: fmt,
            blend: {
              color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
              alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }
            }
          }]
        },
        primitive: { topology: 'triangle-list' }
      }, true);
    } catch (eDot) {
      instance.dbgDotsPipeline = null;
      try { console.log('LiquidWGPU: dbg-dots pipeline build failed (' + ((eDot && eDot.message) || eDot) + ')'); } catch (_) {}
    }

    // --- Stage 7b — surface-render pipelines (v24.113) ---
    // Optional: any failure here leaves surfReady=false and the legacy
    // disc renderer keeps drawing; it must never take down Stage 7.
    try {
      var fieldMod = dev.createShaderModule({ code: toyNativeShader(instance, WGSL_SURFACE_COMMON + WGSL_SURFACE_FIELD) });
      var fieldDescriptor = {
        label: 'liquid.surfField',
        layout: dev.createPipelineLayout({ bindGroupLayouts: [bgl] }),
        vertex: { module: fieldMod, entryPoint: 'vs' },
        fragment: {
          module: fieldMod,
          entryPoint: 'fs',
          targets: [{
            format: 'rgba16float',
            // Pure additive accumulation of the splat weights.
            blend: {
              color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
              alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }
            }
          }, {
            format: 'rgba16float',
            blend: {
              color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
              alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }
            }
          }, {
            format: 'r16float',
            blend: { color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
              alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' } }
          }]
        },
        primitive: { topology: 'triangle-strip' }
      };
      queuePipeline(instance, instance, 'surfFieldPipeline', fieldDescriptor, 'surfReady');
      // Most scenes hold no mineral liquid. Leaving its target out of the pass
      // saves nearly half of the splat pass's memory traffic. The texture keeps
      // the zeros it was last cleared to (see runRender).
      queuePipeline(instance, instance, 'surfFieldNoPigment', Object.assign({}, fieldDescriptor, { label: 'liquid.surfFieldPlain',
        fragment: Object.assign({}, fieldDescriptor.fragment, { targets: [fieldDescriptor.fragment.targets[0], null, fieldDescriptor.fragment.targets[2]] }) }), 'surfReady');
      if (instance.surfaceFromPositions) {
        var supportMod = dev.createShaderModule({ code: toyNativeShader(instance, WGSL_SURFACE_COMMON + WGSL_SURFACE_SUPPORT) });
        queuePipeline(instance, instance, 'surfSupportPipeline', {
          label: 'liquid.positionSupport', layout: fieldDescriptor.layout,
          vertex: { module: supportMod, entryPoint: 'vs' },
          fragment: { module: supportMod, entryPoint: 'fs', targets: [{
            format: 'r16float', blend: {
              color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
              alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }
            }
          }] }, primitive: fieldDescriptor.primitive
        }, 'surfReady');
        instance.surfReconstructBGL = dev.createBindGroupLayout({ label: 'liquid.positionReconstructionBGL',
          entries: renderEntries.concat([{ binding: 6, visibility: GPUShaderStage.VERTEX,
            texture: { sampleType: 'unfilterable-float' } }]) });
        var reconstructMod = dev.createShaderModule({ code: toyNativeShader(instance, WGSL_SURFACE_COMMON + WGSL_SURFACE_RECONSTRUCT) });
        queuePipeline(instance, instance, 'surfReconstructPipeline', Object.assign({}, fieldDescriptor, {
          label: 'liquid.positionReconstruction',
          layout: dev.createPipelineLayout({ bindGroupLayouts: [instance.surfReconstructBGL] }),
          vertex: { module: reconstructMod, entryPoint: 'vs' },
          fragment: Object.assign({}, fieldDescriptor.fragment, { module: reconstructMod })
        }), 'surfReady');
      }
      instance.surfCompositeBGL = dev.createBindGroupLayout({
        label: 'liquid.surfCompositeBGL',
        entries: [
          { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
          { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
          { binding: 2, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
          { binding: 3, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } },
          { binding: 4, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
          { binding: 5, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'unfilterable-float' } }
        ]
      });
      instance.lakeBGL=dev.createBindGroupLayout({label:'liquid.lakeOptics',entries:[
        {binding:0,visibility:GPUShaderStage.FRAGMENT|GPUShaderStage.VERTEX,texture:{}},
        {binding:1,visibility:GPUShaderStage.FRAGMENT|GPUShaderStage.VERTEX,texture:{}},
        {binding:2,visibility:GPUShaderStage.FRAGMENT|GPUShaderStage.VERTEX,sampler:{}},
        {binding:3,visibility:GPUShaderStage.FRAGMENT,texture:{}}
      ]});
      if (instance.liquid && instance.liquid.getReflection) {
        var survey=dev.createShaderModule({label:'liquid.waterlines', code:WGSL_SURFACE_COMMON+WGSL_SURFACE_TILE_LAKE+WGSL_WATERLINES});
        queuePipeline(instance, instance, 'lakeSurvey', {label:'liquid.waterlines',layout:'auto',
          compute:{module:survey,entryPoint:'waterlines'}}, 'surfReady');
        var fit=dev.createShaderModule({label:'liquid.fitSurface', code:WGSL_SURFACE_COMMON+WGSL_SURFACE_TILE_LAKE+WGSL_LAKE_FIT});
        queuePipeline(instance, instance, 'lakeFit', {label:'liquid.fitSurface',layout:'auto',
          compute:{module:fit,entryPoint:'fitSurface'}}, 'surfReady');
        var swell=dev.createShaderModule({label:'liquid.fitSwell', code:WGSL_SURFACE_COMMON+WGSL_SURFACE_TILE_LAKE+WGSL_LAKE_SWELL});
        queuePipeline(instance, instance, 'lakeSwell', {label:'liquid.fitSwell',layout:'auto',
          compute:{module:swell,entryPoint:'fitSwell'}}, 'surfReady');
      }
      buildSurfaceTiles(instance);
      var compMod = dev.createShaderModule({ label:'liquid.opticalSurface',
        code: WGSL_TERRAIN_RENDER + WGSL_SURFACE_COMMON + WGSL_LAKE_OPTICS + WGSL_SURFACE_COMPOSITE + WGSL_SURFACE_TILE_QUADS });
      var surfaceLayout = dev.createPipelineLayout({bindGroupLayouts:[
        instance.surfCompositeBGL, instance.terrainRenderBGL, instance.lakeBGL]});
      queuePipeline(instance, instance, 'surfCompositePipeline', {
        label: 'liquid.surfComposite',
        layout: surfaceLayout,
        vertex: { module: compMod, entryPoint: 'vs' },
        fragment: {
          module: compMod,
          entryPoint: 'fs',
          targets: [{
            format: fmt,
            blend: {
              color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
              alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }
            }
          }]
        },
        primitive: { topology: 'triangle-list' }
      }, 'surfReady');
      queuePipeline(instance, instance, 'surfTilePipeline', {
        label: 'liquid.surfTiles',
        layout: dev.createPipelineLayout({bindGroupLayouts:[
          instance.surfCompositeBGL, instance.terrainRenderBGL, instance.lakeBGL, instance.surfTiles.readBGL]}),
        vertex: { module: compMod, entryPoint: 'vsTiles' },
        fragment: { module: compMod, entryPoint: 'fs', targets: [{ format: fmt, blend: {
          color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
          alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' } } }] },
        primitive: { topology: 'triangle-strip' }
      }, 'surfReady');
      if (instance.liquid && instance.liquid.getReflection) {
        queuePipeline(instance, instance, 'lakeReturn', {
          label:'liquid.glassReturn',layout:surfaceLayout,
          vertex:{module:compMod,entryPoint:'returnVS'},
          fragment:{module:compMod,entryPoint:'returnFS',targets:[{
            format:fmt,blend:{
              color:{srcFactor:'one',dstFactor:'one-minus-src-alpha',operation:'add'},
              alpha:{srcFactor:'one',dstFactor:'one-minus-src-alpha',operation:'add'}
            }
          }]}, primitive:{topology:'triangle-list'}
        }, 'surfReady');
      }
      instance.surfReady = true;
    } catch (eSurf) {
      instance.surfReady = false;
      try { console.log('LiquidWGPU Stage 7b: surface-render pipeline build failed (' + ((eSurf && eSurf.message) || eSurf) + '); legacy disc renderer stays.'); } catch (_) {}
    }

    // --- v26.16 field-coverage droplet pipeline (visible strays/spray) ---
    // Its own layout adds the completed density field as a vertex-stage
    // texture. A build failure only loses droplets, never the surface path.
    try {
      instance.surfDropletBGL = dev.createBindGroupLayout({
        label: 'liquid.surfDropletBGL',
        entries: [
          { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
          { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
          { binding: 3, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
          { binding: 4, visibility: GPUShaderStage.VERTEX, texture: { sampleType: 'unfilterable-float' } },
          { binding: 5, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
          { binding: 6, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } },
          { binding: 7, visibility: GPUShaderStage.VERTEX, texture: { sampleType: 'unfilterable-float' } }
        ]
      });
      var dropMod = dev.createShaderModule({ code: toyNativeShader(instance, WGSL_TERRAIN_RENDER + WGSL_SURFACE_COMMON + WGSL_SURFACE_DROPLETS) });
      function particlePipeline(key, label, entryPoint) { queuePipeline(instance, instance, key, {
        label: label,
        layout: dev.createPipelineLayout({ bindGroupLayouts: [instance.surfDropletBGL, instance.terrainRenderBGL] }),
        vertex: { module: dropMod, entryPoint: entryPoint },
        fragment: {
          module: dropMod,
          entryPoint: 'fs',
          targets: [{
            format: fmt,
            blend: {
              color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
              alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }
            }
          }]
        },
        primitive: { topology: 'triangle-strip' }
      }, true); }
      particlePipeline('surfDropletPipeline', 'liquid.surfDroplets', 'vs');
      particlePipeline('surfGrainPipeline', 'liquid.surfGrains', 'vsGrains');
    } catch (eDrop) {
      instance.surfDropletPipeline = null;
      instance.surfGrainPipeline = null;
      instance.surfDropletBGL = null;
      try { console.log('LiquidWGPU: droplet pipeline build failed (' + ((eDrop && eDrop.message) || eDrop) + ')'); } catch (_) {}
    }
  }

  function buildSurfaceTiles(instance) {
    var dev = instance.device, C = GPUShaderStage.COMPUTE;
    var bgl = dev.createBindGroupLayout({ label: 'liquid.surfaceTiles', entries: [
      { binding: 0, visibility: C, buffer: { type: 'uniform' } }, { binding: 1, visibility: C, buffer: { type: 'read-only-storage' } },
      { binding: 2, visibility: C, buffer: { type: 'read-only-storage' } }, { binding: 3, visibility: C, buffer: { type: 'storage' } },
      { binding: 4, visibility: C, buffer: { type: 'storage' } }, { binding: 5, visibility: C, buffer: { type: 'uniform' } }] });
    var layout = dev.createPipelineLayout({ bindGroupLayouts: [bgl] });
    var module = dev.createShaderModule({ label: 'liquid.surfaceTiles', code: WGSL_SURFACE_COMMON + WGSL_SURFACE_TILES });
    var tiles = instance.surfTiles = { bgl: bgl, span: new Uint32Array(8), groups: null,
      bind: function (pos, flag, stream) { return dev.createBindGroup({ label: 'liquid.surfaceTiles', layout: bgl,
        entries: [instance.renderParamsBuf, pos, flag, tiles.marks, tiles.state, tiles.spans[stream]].map(function (buffer, i) { return { binding: i, resource: { buffer: buffer } }; }) }); },
      readBGL: dev.createBindGroupLayout({ label: 'liquid.surfaceTileQuads', entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
        { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform' } }] }),
      // Resident particles, then draw-only flakes: same tiles, different counts.
      spans: [0, 1].map(function (i) { return dev.createBuffer({ label: 'liquid.surfaceTileSpan' + i, size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }); }) };
    ['mark', 'grow', 'reset'].forEach(function (name) {
      queuePipeline(instance, tiles, name, { label: 'liquid.tiles.' + name, layout: layout, compute: { module: module, entryPoint: name } }, 'surfReady');
    });
  }

  // Size the tile grid for this canvas and view, and bind its buffers. Splat
  // reach mirrors WGSL_SURFACE_FIELD's vertex shader, corner included.
  function surfaceTilesReady(instance, cw, ch, count, flakes) {
    var tiles = instance.surfTiles, rh = instance.renderParamsHost, dev = instance.device;
    if (!tiles || !instance.surfTilePipeline || instance.toyNativeFactory || instance.materialSlip) return false;
    var scale = rh[2], half = 0.75 * Math.max(rh[5], rh[6]) * rh[22];
    if (rh[32] > 0.5) half = Math.max(half, 3.6 * scale);
    half = Math.max(half, 0.8);
    var across = Math.max(half, 1.78 * scale, 1.8), along = Math.max(half, Math.max(1.78 * scale, 1.8) + 3.4 * scale * Math.max(0, rh[30]));
    var reach = Math.ceil((Math.max(12 * scale, 3 * Math.max(1, rh[29])) + Math.sqrt(across * across + along * along) + 2) / SURFACE_TILE);
    var w = Math.ceil(cw / SURFACE_TILE) + 2 * reach, h = Math.ceil(ch / SURFACE_TILE) + 2 * reach;
    if (!(reach > 0 && reach < 16)) return false;
    if (tiles.w !== w || tiles.h !== h || tiles.reach !== reach || tiles.field !== instance.surfTexView) {
      if (tiles.marks) { tiles.marks.destroy(); tiles.state.destroy(); }
      // A new grid starts at zero, so every tile is visited until it settles.
      tiles.marks = dev.createBuffer({ label: 'liquid.surfaceTileMarks', size: w * h * 8, usage: GPUBufferUsage.STORAGE });
      tiles.state = dev.createBuffer({ label: 'liquid.surfaceTileState', size: w * h * 8, usage: GPUBufferUsage.STORAGE });
      tiles.w = w; tiles.h = h; tiles.reach = reach; tiles.field = instance.surfTexView; tiles.flakes = null;
      tiles.quads = dev.createBindGroup({ layout: tiles.readBGL, entries: [{ binding: 0, resource: { buffer: tiles.state } }, { binding: 1, resource: { buffer: tiles.spans[0] } }] });
      tiles.lake = instance.lakeSurvey ? [instance.lakeSurvey, instance.lakeFit, instance.lakeSwell].map(function (pipeline) {
        return dev.createBindGroup({ layout: pipeline.getBindGroupLayout(1), entries: [{ binding: 0, resource: { buffer: tiles.state } }, { binding: 1, resource: { buffer: tiles.spans[0] } }] });
      }) : null;
      tiles.groups = [tiles.bind(instance.buf.pos, instance.buf.flag, 0), null];
    }
    if (flakes > 0 && tiles.flakes !== instance.snowRenderPos) {
      tiles.flakes = instance.snowRenderPos; tiles.groups[1] = tiles.bind(instance.snowRenderPos, instance.snowRenderFlags, 1);
    }
    tiles.span.set([w, h, reach, count, w, h, reach, flakes]);
    instance.queue.writeBuffer(tiles.spans[0], 0, tiles.span, 0, 4);
    instance.queue.writeBuffer(tiles.spans[1], 0, tiles.span, 4, 4);
    return true;
  }
  function markSurfaceTiles(instance, enc, count, flakes) {
    var tiles = instance.surfTiles, pass = enc.beginComputePass({ label: 'liquid.surfaceTiles' }), cells = tiles.w * tiles.h;
    pass.setPipeline(tiles.mark);
    if (count > 0) { pass.setBindGroup(0, tiles.groups[0]); pass.dispatchWorkgroups(Math.ceil(count / 256)); }
    if (flakes > 0) { pass.setBindGroup(0, tiles.groups[1]); pass.dispatchWorkgroups(Math.ceil(flakes / 256)); }
    pass.setBindGroup(0, tiles.groups[0]);
    pass.setPipeline(tiles.grow); pass.dispatchWorkgroups(Math.ceil(cells / 256));
    pass.setPipeline(tiles.reset); pass.dispatchWorkgroups(Math.ceil(cells * 2 / 256));
    pass.end();
  }
  // Which optional materials the pool holds: minerals (2 to 4) and snow (5).
  // Particles only change type through the mirror, whose sequence number
  // moves with every change. The GPU can keep a removed particle until its
  // next step, so a material is only dropped after a few frames without it.
  // Hosts without a mirror keep every draw.
  function surfaceMaterials(instance) {
    var L = instance.liquid, seq = L && typeof L.getMutationSeq === 'function' ? L.getMutationSeq() : null;
    var seen = instance.surfMaterials || (instance.surfMaterials = { seq: -1, n: -1, hasMinerals: true, hasSnow: true, mineralFrames: 8, snowFrames: 8, minerals: true, snow: true });
    if (seq === null || !L.arrays || !L.arrays.type || instance.toyNativeFactory || instance.materialSlip) return seen;
    var n = L.getCount() | 0, type = L.arrays.type;
    if (seen.seq !== seq || seen.n !== n) {
      seen.seq = seq; seen.n = n; seen.hasMinerals = seen.hasSnow = false;
      for (var i = 0; i < n && !(seen.hasMinerals && seen.hasSnow); i++) {
        if (type[i] === 5) seen.hasSnow = true;
        else if (type[i] >= 2) seen.hasMinerals = true;
      }
    }
    seen.mineralFrames = seen.hasMinerals ? 8 : Math.max(0, seen.mineralFrames - 1);
    seen.snowFrames = seen.hasSnow ? 8 : Math.max(0, seen.snowFrames - 1);
    seen.minerals = seen.mineralFrames > 0; seen.snow = seen.snowFrames > 0;
    return seen;
  }

  function dropLakeTargets(instance) {
    if (instance.lakeScene) instance.lakeScene.destroy();
    if (instance.lakeLines) instance.lakeLines.destroy();
    if (instance.swellTex) instance.swellTex.forEach(function(tex){tex.destroy();});
    if (instance.swellRate) instance.swellRate.forEach(function(tex){tex.destroy();});
    instance.swellTex=instance.swellRate=null;
    if (instance.lakeShape) instance.lakeShape.forEach(function(tex){tex.destroy();});
    instance.lakeShape=null;
    instance.lakeLast=null;
    instance.lakeIndex=0;
  }

  // The shape buffers trade roles each frame, without copying them or
  // rebinding textures. Other hosts bind one neutral texel and skip the work.
  function lakeTargets(instance,cw,ch) {
    var dev=instance.device;
    dropLakeTargets(instance);
    if (!instance.lakeSurvey) cw=ch=1;
    instance.lakeScene=dev.createTexture({label:'liquid.litWorld',size:[cw,ch],format:'rgba8unorm',
      usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST|GPUTextureUsage.RENDER_ATTACHMENT});
    var size=[Math.ceil(cw/2),Math.ceil(ch/2)];
    var usage=GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.STORAGE_BINDING;
    var scene=instance.lakeScene.createView(), sampler=instance.terrainRenderSampler;
    instance.lakeShape=[];
    instance.lakeViews=[];
    instance.lakeFits=[];
    instance.swellGroups=[];
    instance.swellTex=[];
    instance.swellRate=[];
    var small=[Math.ceil(cw/8),Math.ceil(ch/8)];
    var views=[], broad=[], rates=[];
    for (var i=0;i<(instance.lakeSurvey?2:1);i++) {
      var tex=dev.createTexture({label:'liquid.lakeShape'+i,size:size,format:'rgba16float',usage:usage});
      instance.lakeShape.push(tex);
      views.push(tex.createView());
      var wave=dev.createTexture({label:'liquid.longWave'+i,size:small,format:'rgba16float',usage:usage});
      instance.swellTex.push(wave);
      broad.push(wave.createView());
      if (instance.lakeSurvey) {
        var speed=dev.createTexture({label:'liquid.waveRate'+i,size:small,format:'rgba16float',usage:usage});
        instance.swellRate.push(speed);
        rates.push(speed.createView());
      }
      instance.lakeViews.push(dev.createBindGroup({label:'liquid.optics'+i,layout:instance.lakeBGL,entries:[
        {binding:0,resource:scene},{binding:1,resource:views[i]},{binding:2,resource:sampler},
        {binding:3,resource:broad[i]}
      ]}));
    }
    if (!instance.lakeSurvey) return;
    instance.lakeLines=dev.createTexture({label:'liquid.runHeights',size:size,format:'r32float',usage:usage});
    var lines=instance.lakeLines.createView();
    var params={buffer:instance.renderParamsBuf};
    instance.lakeSurveyBG=dev.createBindGroup({label:'liquid.waterlines',layout:instance.lakeSurvey.getBindGroupLayout(0),entries:[
      {binding:0,resource:params},{binding:1,resource:instance.surfTexView},{binding:2,resource:lines},
      {binding:3,resource:instance.surfPigmentTexView}
    ]});
    for (var j=0;j<2;j++) {
      instance.lakeFits.push(dev.createBindGroup({label:'liquid.fit'+j,layout:instance.lakeFit.getBindGroupLayout(0),entries:[
        {binding:0,resource:params},{binding:1,resource:lines},{binding:2,resource:views[1-j]},
        {binding:3,resource:sampler},{binding:4,resource:views[j]}
      ]}));
      instance.swellGroups.push(dev.createBindGroup({label:'liquid.longWave'+j,layout:instance.lakeSwell.getBindGroupLayout(0),entries:[
        {binding:0,resource:params},{binding:1,resource:views[j]},
        {binding:2,resource:sampler},{binding:3,resource:broad[j]},
        {binding:4,resource:broad[1-j]},{binding:5,resource:rates[1-j]},
        {binding:6,resource:rates[j]}
      ]}));
    }
  }

  /* ---- The lake's picture, one frame late where asking now would wait ----
     The lake reflects the finished scene, so it needs the game's canvas as a
     texture. Chrome copies it on the GPU in 0.1 ms. Safari reads it back and
     sends it again, and the read waits for all GPU work before it, physics
     included: 3.5 ms a frame on an M1 Pro and 12 with slower physics, with
     the whole game stopped. When the call proves to wait, keep a copy of each
     scene and upload it at the start of the next frame, long after the GPU
     finished it. The shader shifts it by the camera's move since. A host that
     never calls beginFrame keeps the direct copy. */
  function beginLakePicture(instance) {
    instance.hostFrame = (instance.hostFrame | 0) + 1;
    var held = instance.lakeHeld;
    if (!held || !held.taken) return;
    held.taken = false;
    if (!instance.lakeScene || instance.lakeBlocked || performance.now() - held.at > 250 ||
        instance.lakeScene.width !== held.canvas.width || instance.lakeScene.height !== held.canvas.height) return;
    try {
      instance.queue.copyExternalImageToTexture({source:held.canvas},{texture:instance.lakeScene},[held.canvas.width,held.canvas.height]);
      held.shown = {frame:instance.hostFrame,texture:instance.lakeScene,x:held.x,y:held.y,scale:held.scale};
    } catch (e) { instance.lakeLate = false; }
  }
  function sendLakePicture(instance,source,cw,ch,rh) {
    rh[144]=rh[145]=0; rh[146]=1;
    var held=instance.lakeHeld, shown=held&&held.shown;
    if (instance.lakeLate) {
      if (!held) { held=instance.lakeHeld={canvas:document.createElement('canvas')}; held.pen=held.canvas.getContext('2d'); }
      if (held.canvas.width!==cw || held.canvas.height!==ch) { held.canvas.width=cw; held.canvas.height=ch; }
      held.pen.globalCompositeOperation='copy'; held.pen.drawImage(source,0,0);
      held.taken=true; held.at=performance.now(); held.x=rh[0]; held.y=rh[1]; held.scale=rh[2];
      if (shown && shown.frame===instance.hostFrame && shown.texture===instance.lakeScene) {
        rh[144]=(rh[0]-shown.x)*shown.scale; rh[145]=(rh[1]-shown.y)*shown.scale; rh[146]=shown.scale/rh[2];
        return;
      }
    }
    var asked=performance.now();
    instance.queue.copyExternalImageToTexture({source:source},{texture:instance.lakeScene},[cw,ch]);
    if (instance.lakeLate || !instance.hostFrame) return;
    // One slow call is a hitch. Six of eight is a browser that waits.
    if (performance.now()-asked>=1) instance.lakeWaits=(instance.lakeWaits | 0)+1;
    instance.lakeAsked=(instance.lakeAsked | 0)+1;
    if (instance.lakeAsked>=8) { instance.lakeLate=instance.lakeWaits>=6; instance.lakeWaits=instance.lakeAsked=0; }
  }
  function captureLakeScene(instance,cw,ch) {
    var source=instance.mainCanvas;
    if (!instance.lakeSurvey || !source || source.width!==cw || source.height!==ch || instance.lakeBlocked) return false;
    var lake=instance.liquid.getReflection();
    if (!lake) return false;
    var rh=instance.renderParamsHost;
    try {
      sendLakePicture(instance,source,cw,ch,rh);
    } catch(e) {
      // A tainted source should cost the reflection, never the solver.
      instance.lakeBlocked=true;
      console.warn('Sluice: scene capture unavailable',e);
      return false;
    }
    // The last lane is how strong the reflection is, so a host can fade it.
    rh[124]=lake.x; rh[125]=lake.y; rh[126]=lake.pulse; rh[127]=lake.shine>0?Math.min(1,lake.shine):1;
    rh[128]=lake.rigX; rh[129]=lake.rigY;
    rh[130]=lake.wet || 0; rh[131]=lake.speed || 0;
    var last=instance.lakeLast;
    if (last && last.world===lake.world) {
      var dt=lake.time-last.time;
      if (dt>=0 && dt<.115) {
        rh[132]=last.x; rh[133]=last.y; rh[134]=last.scale;
        rh[135]=Math.max(.000001,dt);
      }
    }
    instance.lakeLast={world:lake.world,time:lake.time,x:rh[0],y:rh[1],scale:rh[2]};
    instance.lakeIndex=1-instance.lakeIndex;
    if (lake.waves) for(var j=0;j<2;j++){
      var wave=lake.waves[j];
      if (!wave || lake.time-wave.at>2.25) continue;
      var off=136+j*4;
      rh[off]=wave.x; rh[off+1]=wave.y;
      rh[off+2]=lake.time-wave.at; rh[off+3]=wave.strength;
    }
    return true;
  }

  // (Re)create the offscreen field texture + the composite bind group when
  // the canvas size changes. Returns true when the surface path is usable.
  function ensureSurfaceTargets(instance, cw, ch) {
    if (!instance.surfReady) return false;
    if (instance.surfTex && instance.surfTexW === cw && instance.surfTexH === ch) return true;
    try {
      if (instance.surfTex) { try { instance.surfTex.destroy(); } catch (_) {} }
      instance.surfTex = instance.device.createTexture({
        label: 'liquid.surfField',
        size: { width: Math.max(1, cw), height: Math.max(1, ch) },
        format: 'rgba16float',
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
      });
      instance.surfTexView = instance.surfTex.createView();
      if (instance.surfSupportPipeline) {
        if (instance.surfSupportTex) instance.surfSupportTex.destroy();
        instance.surfSupportTex = instance.device.createTexture({ label: 'liquid.positionSupport',
          size: [Math.max(1, cw), Math.max(1, ch)], format: 'r16float',
          usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
        instance.surfSupportView = instance.surfSupportTex.createView();
        instance.surfReconstructBG = instance.device.createBindGroup({ label: 'liquid.positionReconstructionBG',
          layout: instance.surfReconstructBGL, entries: [
            { binding: 0, resource: { buffer: instance.renderParamsBuf } },
            { binding: 1, resource: { buffer: instance.buf.pos } },
            { binding: 2, resource: { buffer: instance.buf.aux } },
            { binding: 3, resource: { buffer: instance.buf.flag } },
            { binding: 4, resource: { buffer: instance.paramsBuf } },
            { binding: 5, resource: { buffer: instance.buf.cellCount } },
            { binding: 6, resource: instance.surfSupportView }
          ] });
      }
      if (instance.surfPigmentTex) { try { instance.surfPigmentTex.destroy(); } catch (_) {} }
      instance.surfPigmentTex = instance.device.createTexture({
        label: 'liquid.surfPigment',
        size: { width: Math.max(1, cw), height: Math.max(1, ch) },
        format: 'rgba16float',
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
      });
      instance.surfPigmentTexView = instance.surfPigmentTex.createView();
      if (instance.surfSnowTex) instance.surfSnowTex.destroy();
      instance.surfSnowTex = instance.device.createTexture({ label: 'liquid.snowDensity',
        size: [Math.max(1,cw),Math.max(1,ch)], format: 'r16float',
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
      instance.surfSnowView = instance.surfSnowTex.createView();
      lakeTargets(instance,cw,ch);
      instance.surfTexW = cw;
      instance.surfTexH = ch;
      instance.surfCompositeBG = instance.device.createBindGroup({
        label: 'liquid.surfCompositeBG',
        layout: instance.surfCompositeBGL,
        entries: [
          { binding: 0, resource: { buffer: instance.renderParamsBuf } },
          { binding: 1, resource: instance.surfTexView },
          { binding: 2, resource: { buffer: instance.paramsBuf } },
          { binding: 3, resource: { buffer: instance.buf.terrainMask } },
          { binding: 4, resource: instance.surfPigmentTexView },
          { binding: 5, resource: instance.surfSnowView }
        ]
      });
      if (instance.surfDropletBGL) {
        instance.surfDropletBG = instance.device.createBindGroup({
          label: 'liquid.surfDropletBG',
          layout: instance.surfDropletBGL,
          entries: [
            { binding: 0, resource: { buffer: instance.renderParamsBuf } },
            { binding: 1, resource: { buffer: instance.buf.pos } },
            { binding: 3, resource: { buffer: instance.buf.flag } },
            { binding: 4, resource: instance.surfTexView },
            { binding: 5, resource: { buffer: instance.paramsBuf } },
            { binding: 6, resource: { buffer: instance.buf.terrainMask } },
            { binding: 7, resource: instance.surfSnowView }
          ]
        });
      } else {
        instance.surfDropletBG = null;
      }
      return true;
    } catch (eTex) {
      instance.surfReady = false;
      try { console.log('LiquidWGPU Stage 7b: field texture build failed (' + ((eTex && eTex.message) || eTex) + '); legacy disc renderer stays.'); } catch (_) {}
      return false;
    }
  }

  function encodeSurfaceAirMask(instance, enc) {
    var model = instance.toyMembrane, buffers = model && model.buffers;
    if (!instance.surfaceFromPositions || !buffers || !buffers.position || !buffers.material || !buffers.ledger) return;
    var dev = instance.device;
    if (!instance.surfAirMaskPipeline) {
      var shader = dev.createShaderModule({ code: WGSL_SURFACE_COMMON + WGSL_SURFACE_AIR_MASK });
      instance.surfAirMaskPipeline = dev.createRenderPipeline({ label: 'liquid.resolvedAirMask', layout: 'auto',
        vertex: { module: shader, entryPoint: 'vs' },
        fragment: { module: shader, entryPoint: 'fs', targets: [{ format: instance.renderFormat, blend: {
          color: { srcFactor: 'zero', dstFactor: 'one-minus-src-alpha', operation: 'add' },
          alpha: { srcFactor: 'zero', dstFactor: 'one-minus-src-alpha', operation: 'add' }
        } }] }, primitive: { topology: 'triangle-list' } });
      instance.surfAirArgs = dev.createBuffer({ size: 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT });
      var argsShader = dev.createShaderModule({ code: /* wgsl */ `
@group(0) @binding(0) var<storage, read> ledger : array<i32>;
@group(0) @binding(1) var<storage, read> positions : array<vec4<f32>>;
@group(0) @binding(2) var<storage, read_write> args : array<u32>;
@compute @workgroup_size(1) fn main() {
  args[0] = 6u; args[1] = min(u32(max(0, ledger[4])), arrayLength(&positions)); args[2] = 0u; args[3] = 0u;
}` });
      instance.surfAirArgsPipeline = dev.createComputePipeline({ layout: 'auto', compute: { module: argsShader, entryPoint: 'main' } });
    }
    if (instance.surfAirModel !== model) {
      instance.surfAirModel = model;
      instance.surfAirMaskBG = dev.createBindGroup({ layout: instance.surfAirMaskPipeline.getBindGroupLayout(0), entries: [
        { binding: 0, resource: { buffer: instance.renderParamsBuf } },
        { binding: 1, resource: { buffer: buffers.position } },
        { binding: 2, resource: { buffer: buffers.material } },
        { binding: 3, resource: { buffer: buffers.ledger } }
      ] });
      instance.surfAirArgsBG = dev.createBindGroup({ layout: instance.surfAirArgsPipeline.getBindGroupLayout(0), entries: [
        { binding: 0, resource: { buffer: buffers.ledger } },
        { binding: 1, resource: { buffer: buffers.position } },
        { binding: 2, resource: { buffer: instance.surfAirArgs } }
      ] });
    }
    var argsPass = enc.beginComputePass({ label: 'liquid.resolvedAirDrawArgs' });
    argsPass.setPipeline(instance.surfAirArgsPipeline); argsPass.setBindGroup(0, instance.surfAirArgsBG);
    argsPass.dispatchWorkgroups(1); argsPass.end();
    var maskPass = enc.beginRenderPass({ label: 'liquid.resolvedAirMask', colorAttachments: [{
      view: instance.renderCtx.getCurrentTexture().createView(), loadOp: 'load', storeOp: 'store' }] });
    maskPass.setPipeline(instance.surfAirMaskPipeline); maskPass.setBindGroup(0, instance.surfAirMaskBG);
    maskPass.drawIndirect(instance.surfAirArgs, 0); maskPass.end();
  }

  /* Render the GPU particle buffer to liquidWGPUCanvas. `view` carries the
   * camera + canvas state: { camX, camY, dpr, worldScale, canvasW,
   * canvasH, viewW?, viewH?, count? }. Writes the RenderParams uniform,
   * resizes the canvas to view.canvasW/H if needed, and runs one render
   * pass (clear -> instanced soft-disc draw of `count` particles). The
   * pass clears the canvas each frame — as a DOM-layered canvas the
   * previous frame's pixels persist until overwritten (same reason the
   * CPU renderer always clears). Returns the drawn particle count. */
  function updateTerrainRenderMask(instance) {
    var liq = instance.liquid;
    var mask = liq && liq.getTerrainRenderMask ? liq.getTerrainRenderMask() : null;
    var w = mask ? mask.canvas.width : 1, h = mask ? mask.canvas.height : 1;
    var rebuilt = !instance.terrainRenderTex || instance.terrainRenderW !== w || instance.terrainRenderH !== h;
    if (rebuilt) {
      if (instance.terrainRenderTex) instance.terrainRenderTex.destroy();
      instance.terrainRenderTex = instance.device.createTexture({
        label: 'liquid.terrainRender', size: [w, h], format: 'rgba8unorm',
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT
      });
      instance.terrainRenderW = w; instance.terrainRenderH = h;
      instance.terrainRenderBG = instance.device.createBindGroup({
        layout: instance.terrainRenderBGL,
        entries: [
          { binding: 0, resource: instance.terrainRenderTex.createView() },
          { binding: 1, resource: instance.terrainRenderSampler },
          { binding: 2, resource: { buffer: instance.terrainRenderBuf } }
        ]
      });
    }
    if (rebuilt || instance.terrainRenderSource !== mask || (mask && instance.terrainRenderRevision !== mask.revision)) {
      var rect = instance.terrainRenderHost;
      rect[0] = mask ? mask.x : 0; rect[1] = mask ? mask.y : 0;
      rect[2] = mask ? 1 / w : 0; rect[3] = mask ? 1 / h : 0;
      instance.queue.writeBuffer(instance.terrainRenderBuf, 0, rect);
      if (mask) {
        var patch = !rebuilt && instance.terrainRenderSource === mask &&
          instance.terrainRenderRevision + 1 === mask.revision && mask.patch;
        if (patch) {
          var origin = [patch.x, patch.y];
          instance.queue.copyExternalImageToTexture({ source: mask.canvas, origin: origin },
            { texture: instance.terrainRenderTex, origin: origin }, [patch.width, patch.height]);
          instance.queue.copyExternalImageToTexture({ source: mask.canvas },
            { texture: instance.terrainRenderTex }, [patch.mapWidth, patch.mapHeight]);
        } else {
          instance.queue.copyExternalImageToTexture({ source: mask.canvas }, { texture: instance.terrainRenderTex }, [w, h]);
        }
      }
      instance.terrainRenderSource = mask;
      instance.terrainRenderRevision = mask ? mask.revision : -1;
    }
  }

  // Render-only weather positions use the identical material-5 shader and
  // canvas as simulated snow. They never enter the physics grid or readback.
  // Grow geometrically for conserved powder as well as sky weather. A
  // weather-only draw cap would silently hide the tail of a large flurry.
  function uploadAirborneSnow(instance, flakes) {
    var count = flakes ? Math.min(flakes.length, instance.maxParticles) : 0;
    if (!count) return 0;
    var dev = instance.device;
    if (!instance.snowRenderPos || count > instance.snowRenderCapacity) {
      var capacity = Math.min(instance.maxParticles, Math.max(8192, instance.snowRenderCapacity || 0));
      while (capacity < count) capacity = Math.min(instance.maxParticles, capacity * 2);
      if (instance.snowRenderPos) instance.snowRenderPos.destroy();
      if (instance.snowRenderFlags) instance.snowRenderFlags.destroy();
      instance.snowRenderCapacity = capacity;
      instance.snowRenderField = null;
      instance.snowRenderHost = new Float32Array(capacity * 4);
      instance.snowRenderPos = dev.createBuffer({ label: 'liquid.snowFlightPos', size: capacity * 16,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
      instance.snowRenderFlags = dev.createBuffer({ label: 'liquid.snowFlightFlags', size: capacity * 4,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
      // type 5 in bits [0:1,6], weather origin 3 in bits [2:3].
      instance.snowFlightFlags = new Uint32Array(capacity);
      instance.snowRenderBG = dev.createBindGroup({ layout: instance.renderBGL, entries: [
        { binding: 0, resource: { buffer: instance.renderParamsBuf } },
        { binding: 1, resource: { buffer: instance.snowRenderPos } },
        // This draw-only stream ignores aux. Reuse the position buffer.
        { binding: 2, resource: { buffer: instance.snowRenderPos } },
        { binding: 3, resource: { buffer: instance.snowRenderFlags } },
        { binding: 4, resource: { buffer: instance.paramsBuf } },
        { binding: 5, resource: { buffer: instance.buf.cellCount } }
      ] });
    }
    if (instance.surfDropletBGL && instance.surfTexView && instance.snowRenderField !== instance.surfTexView) {
      instance.snowDropletBG = dev.createBindGroup({ layout: instance.surfDropletBGL, entries: [
        { binding: 0, resource: { buffer: instance.renderParamsBuf } },
        { binding: 1, resource: { buffer: instance.snowRenderPos } },
        { binding: 3, resource: { buffer: instance.snowRenderFlags } },
        { binding: 4, resource: instance.surfTexView },
        { binding: 5, resource: { buffer: instance.paramsBuf } },
        { binding: 6, resource: { buffer: instance.buf.terrainMask } },
            { binding: 7, resource: instance.surfSnowView }
      ] });
      instance.snowRenderField = instance.surfTexView;
    }
    var host = instance.snowRenderHost;
    for (var i = 0; i < count; i++) {
      var p = flakes[i], k = i * 4;
      host[k] = p.x; host[k + 1] = p.y; host[k + 2] = p.vx; host[k + 3] = p.vy;
      // Bit 7 marks this draw-only stream. Size follows the crystal when
      // the weather array is sorted or compacted after a landing.
      instance.snowFlightFlags[i] = 77 | 128 | ((p.size * 255 | 0) << 8);
    }
    instance.queue.writeBuffer(instance.snowRenderFlags, 0, instance.snowFlightFlags.buffer, 0, count*4);
    instance.queue.writeBuffer(instance.snowRenderPos, 0, host.buffer, 0, count * 16);
    return count;
  }

  function runRender(instance, view) {
    if (!instance.renderReady) return 0;
    view = view || {};
    var cv  = instance.renderCanvas;
    var ctx = instance.renderCtx;
    var dev = instance.device;
    // Resize to the requested device-pixel size (mirrors the CPU
    // renderer's per-frame canvas.width sync). A webgpu context tracks its
    // canvas size automatically — no reconfigure needed on resize.
    var cw = (view.canvasW | 0) || cv.width;
    var ch = (view.canvasH | 0) || cv.height;
    // A phone short of fill rate draws its water smaller; the page scales it.
    var drawScale = view.canvasW && instance.drawScale > 0 && instance.drawScale < 1 ? instance.drawScale : 1;
    if (drawScale < 1) { cw = Math.max(1, Math.round(cw * drawScale)); ch = Math.max(1, Math.round(ch * drawScale)); }
    if (cv.width !== cw)  cv.width  = cw;
    if (cv.height !== ch) cv.height = ch;
    liquidWGPUPositionDOM(instance, view);
    updateTerrainRenderMask(instance);

    // Live particle count to draw — clamp to the allocated buffer.
    var count = (typeof view.count === 'number')
      ? (view.count | 0)
      : (instance.uploadedCount | 0);
    if (count < 0) count = 0;
    if (count > instance.maxParticles) count = instance.maxParticles;

    // RenderParams — CPU-compute dpws + the per-fluid size bases so the
    // shader is a pure mul-add (== CPU drawLiquidsWebGL sizeBase chain).
    var dpws = (typeof view.dpws === 'number')
      ? view.dpws
      : ((view.dpr || 1) * (view.worldScale || 1));
    dpws *= drawScale;
    var sizeBase = LIQUID_RENDER_SIZE_BASE * dpws;
    var rh = instance.renderParamsHost;
    rh[0] = view.camX || 0;
    rh[1] = view.camY || 0;
    rh[2] = dpws;
    rh[3] = cw;
    rh[4] = ch;
    rh[5] = sizeBase * LIQUID_WATER_PARTICLE_SIZE;
    rh[6] = sizeBase * LIQUID_OIL_PARTICLE_SIZE;
    rh[7] = instance.volumeSplats ? 1 : 0;
    // v14.25 — live fluid colours. Lanes 8..19 mirror the WGSL vec4 fields
    // waterColor / waterFoam / oilColor; setRenderParam() mutates these
    // module vars so the next frame picks up the new colour, no recompile.
    rh[8]  = LIQUID_WATER_R;      rh[9]  = LIQUID_WATER_G;
    rh[10] = LIQUID_WATER_B;     rh[11] = LIQUID_WATER_ALPHA;
    rh[12] = LIQUID_WATER_FOAM_R; rh[13] = LIQUID_WATER_FOAM_G;
    rh[14] = LIQUID_WATER_FOAM_B; rh[15] = typeof view.snowLight === 'number' ? view.snowLight : 1;
    rh[16] = LIQUID_OIL_R;       rh[17] = LIQUID_OIL_G;
    rh[18] = LIQUID_OIL_B;       rh[19] = LIQUID_OIL_ALPHA;
    // The surface switch selects the pipeline below. In the creek the
    // droplet switch routes fresh water through the same field as the pool.
    rh[20] = LIQUID_SURFACE_THRESH;
    rh[21] = LIQUID_SURFACE_SOFT;
    rh[22] = LIQUID_SURFACE_RSCALE;
    rh[23] = (view.creekY > 0 || view.bathView) && LIQUID_DROPLETS >= 0.5 ? 1 : 0;
    // Bath heat tint (lanes 24-27). Only the surface composite reads it.
    rh[24] = LIQUID_BATH_TINT_R;   rh[25] = LIQUID_BATH_TINT_G;
    rh[26] = LIQUID_BATH_TINT_B;   rh[27] = LIQUID_BATH_TINT_STR;
    // Gap bridge, contact wetting and render-only droplet stretch (lanes 28-31).
    rh[28] = LIQUID_SURF_BRIDGE;   rh[29] = LIQUID_SURF_BRIDGE_R;
    rh[30] = instance.dropletStretch; rh[31] = instance.surfaceGapBridge;
    rh[32] = instance.surfaceFromPositions ? 1 : 0;
    rh[33]=view.creekY || 0; rh[34]=view.glintTime || 0; rh[35]=view.windTravel || 0;
    // Bath and outdoor views are disjoint. A negative datum selects the
    // lantern reflections, leaving the shared velocity film in the alpha lane.
    if (view.bathView) {
      rh[33] = -view.bathView.mid; rh[34] = view.bathView.seconds; rh[35] = view.bathView.warmth + 2 * (view.bathView.treatment || 0);
    }
    rh.fill(0,36,48);
    if(instance.materialSlip && instance.materialSlip.grainColors)rh.set(instance.materialSlip.grainColors,36);
    var lamp = view.workLamp;
    if (lamp && lamp.power > 0) {
      rh[48] = lamp.x; rh[49] = lamp.y; rh[50] = lamp.dx; rh[51] = lamp.dy;
      rh[52] = lamp.power; rh[53] = lamp.reach; rh[54] = lamp.wet;
      rh.set(lamp.stops, 56);
      rh[120] = lamp.xx; rh[121] = lamp.xy; rh[122] = lamp.yx; rh[123] = lamp.yy;
    } else rh.fill(0, 48, 56);

    // v24.113 — surface render: splat the particles into the offscreen
    // density field, then composite it through the threshold. Falls back
    // to the legacy per-particle discs when toggled off or unavailable.
    var useSurface = LIQUID_SURFACE_RENDER >= 0.5 &&
      ensureSurfaceTargets(instance, cw, ch);
    rh.fill(0,124);
    if (lamp && lamp.power > 0 && lamp.snowTool) rh.set(lamp.snowTool,148);
    var snowCount = uploadAirborneSnow(instance, view.airborneSnow);
    // The lake passes skip sleeping tiles, so they need this frame's marks.
    var tiled = useSurface && surfaceTilesReady(instance, cw, ch, count, snowCount);
    var reflect=tiled && count>0 && captureLakeScene(instance,cw,ch);
    if (!reflect) instance.lakeLast=null;
    instance.queue.writeBuffer(instance.renderParamsBuf, 0, rh);

    var enc = dev.createCommandEncoder({ label: 'liquid.runRender' });
    if (useSurface) {
      if (tiled) markSurfaceTiles(instance, enc, count, snowCount);
      var held = surfaceMaterials(instance);
      var pigment = !instance.surfFieldNoPigment || (instance.surfaceFromPositions && !!instance.surfSupportPipeline) || held.minerals;
      if (!pigment && instance.surfPigmentLive !== instance.surfPigmentTexView) {
        enc.beginRenderPass({ label: 'liquid.pigmentClear', colorAttachments: [{ view: instance.surfPigmentTexView,
          clearValue: { r: 0, g: 0, b: 0, a: 0 }, loadOp: 'clear', storeOp: 'store' }] }).end();
        instance.surfPigmentLive = instance.surfPigmentTexView;
      } else if (pigment) instance.surfPigmentLive = null;
      var reconstruct = instance.surfaceFromPositions && !!instance.surfSupportPipeline;
      if (reconstruct) {
        var supportPass = enc.beginRenderPass({ label: 'liquid.positionSupportPass',
          colorAttachments: [{ view: instance.surfSupportView,
            clearValue: { r: 0, g: 0, b: 0, a: 0 }, loadOp: 'clear', storeOp: 'store' }] });
        supportPass.setPipeline(instance.surfSupportPipeline);
        supportPass.setBindGroup(0, instance.renderBG);
        if (count > 0) supportPass.draw(4, count);
        supportPass.end();
      }
      var fieldPass = enc.beginRenderPass({
        label: 'liquid.surfFieldPass',
        colorAttachments: [{
          view: instance.surfTexView,
          clearValue: { r: 0, g: 0, b: 0, a: 0 },
          loadOp: 'clear',
          storeOp: 'store'
        }, !pigment ? null : {
          view: instance.surfPigmentTexView,
          clearValue: { r: 0, g: 0, b: 0, a: 0 },
          loadOp: 'clear',
          storeOp: 'store'
        }, {
          view: instance.surfSnowView,
          clearValue: { r: 0, g: 0, b: 0, a: 0 }, loadOp: 'clear', storeOp: 'store'
        }]
      });
      if (count > 0) {
        fieldPass.setPipeline(reconstruct ? instance.surfReconstructPipeline : pigment ? instance.surfFieldPipeline : instance.surfFieldNoPigment);
        fieldPass.setBindGroup(0, reconstruct ? instance.surfReconstructBG : instance.renderBG);
        fieldPass.draw(4, count);
      }
      if (snowCount > 0) {
        fieldPass.setPipeline(pigment ? instance.surfFieldPipeline : instance.surfFieldNoPigment);
        fieldPass.setBindGroup(0, instance.snowRenderBG);
        fieldPass.draw(4, snowCount);
      }
      fieldPass.end();
      if (reflect) {
        var survey=enc.beginComputePass({label:'liquid.waterlines'});
        survey.setPipeline(instance.lakeSurvey);
        survey.setBindGroup(0,instance.lakeSurveyBG);survey.setBindGroup(1,instance.surfTiles.lake[0]);
        survey.dispatchWorkgroups(Math.ceil(cw/16),Math.ceil(ch/256));
        survey.end();
        var fit=enc.beginComputePass({label:'liquid.fitSurface'});
        fit.setPipeline(instance.lakeFit);
        fit.setBindGroup(0,instance.lakeFits[instance.lakeIndex]);fit.setBindGroup(1,instance.surfTiles.lake[1]);
        fit.dispatchWorkgroups(Math.ceil(cw/16),Math.ceil(ch/16));
        fit.end();
        var swell=enc.beginComputePass({label:'liquid.fitSwell'});
        swell.setPipeline(instance.lakeSwell);
        swell.setBindGroup(0,instance.swellGroups[instance.lakeIndex]);swell.setBindGroup(1,instance.surfTiles.lake[2]);
        swell.dispatchWorkgroups(Math.ceil(cw/64),Math.ceil(ch/64));
        swell.end();
      }
      var compPass = enc.beginRenderPass({
        label: 'liquid.surfCompositePass',
        colorAttachments: [{
          view: ctx.getCurrentTexture().createView(),
          clearValue: { r: 0, g: 0, b: 0, a: 0 },
          loadOp: 'clear',
          storeOp: 'store'
        }]
      });
      compPass.setPipeline(instance.surfCompositePipeline);
      compPass.setBindGroup(0, instance.surfCompositeBG);
      compPass.setBindGroup(1, instance.terrainRenderBG);
      compPass.setBindGroup(2, instance.lakeViews[instance.lakeIndex]);
      if (tiled && LIQUID_SURFACE_TILES) {
        compPass.setPipeline(instance.surfTilePipeline);
        compPass.setBindGroup(3, instance.surfTiles.quads);
        compPass.draw(4, Math.ceil(cw / SURFACE_TILE) * Math.ceil(ch / SURFACE_TILE));
      } else compPass.draw(3);
      if (reflect && (rh[124]>0 || rh[52]>.05)) {
        compPass.setPipeline(instance.lakeReturn);
        if (rh[124]>0) compPass.draw(6,288);
        if (rh[52]>.05) compPass.draw(6,96,0,288);
      }
      // Droplets blend over the composite in this same pass, in the same
      // order, so the full canvas is not reloaded and stored a second time.
      if (LIQUID_DROPLETS >= 0.5 && instance.surfDropletPipeline && instance.surfGrainPipeline &&
          instance.surfDropletBG && (count > 0 || snowCount > 0)) {
        compPass.setPipeline(instance.surfDropletPipeline);
        compPass.setBindGroup(0, instance.surfDropletBG);
        compPass.setBindGroup(1, instance.terrainRenderBG);
        // In the creek view the field already shades every water drop, and oil
        // never draws one. Without minerals this draw would emit nothing.
        if (count > 0 && (rh[23] < 0.5 || held.minerals)) compPass.draw(4, count);
        // Keep the original grain footprint and pile-density fade. Only the
        // blend order changes, including grains sharing a pool with droplets.
        compPass.setPipeline(instance.surfGrainPipeline);
        if (count > 0 && held.snow) compPass.draw(4, count);
        if (snowCount > 0 && instance.snowDropletBG) {
          compPass.setBindGroup(0, instance.snowDropletBG);
          compPass.draw(4, snowCount);
        }
      }
      compPass.end();
      encodeSurfaceAirMask(instance, enc);
    } else {
      var pass = enc.beginRenderPass({
        label: 'liquid.renderPass',
        colorAttachments: [{
          view: ctx.getCurrentTexture().createView(),
          clearValue: { r: 0, g: 0, b: 0, a: 0 },
          loadOp: 'clear',
          storeOp: 'store'
        }]
      });
      if (count > 0) {
        pass.setPipeline(instance.renderPipeline);
        pass.setBindGroup(0, instance.renderBG);
        pass.setBindGroup(1, instance.terrainRenderBG);
        // 6 verts (unit quad) x `count` instances — one soft disc / particle.
        pass.draw(6, count);
      }
      if (snowCount > 0) {
        pass.setPipeline(instance.renderPipeline);
        pass.setBindGroup(0, instance.snowRenderBG);
        pass.setBindGroup(1, instance.terrainRenderBG);
        pass.draw(6, snowCount);
      }
      pass.end();
    }
    // v26.16: particles not covered by the actual field composite draw as
    // small visible droplets (inside the composite pass above). Interior
    // particles remain surface-only.
    // v24.160 — PARTICLE PROOF overlay: draw each particle as one hard dot
    // ON TOP of the water (loadOp 'load' preserves the composite). Proof of
    // whether a "giant particle" is one particle or a merged cluster.
    if (LIQUID_DBG_PARTICLES >= 0.5 && instance.dbgDotsPipeline && count > 0) {
      var dotPass = enc.beginRenderPass({
        label: 'liquid.dbgDotsPass',
        colorAttachments: [{
          view: ctx.getCurrentTexture().createView(),
          loadOp: 'load',
          storeOp: 'store'
        }]
      });
      dotPass.setPipeline(instance.dbgDotsPipeline);
      dotPass.setBindGroup(0, instance.renderBG);
      dotPass.draw(6, count);
      dotPass.end();
    }
    instance.queue.submit([enc.finish()]);
    return count;
  }

  /* ---- Stage 8 — GPU->CPU readback mirror -----------------------------
   * The Stage-8 bridge: the public liquid API (addLiquidParticle /
   * removeLiquidParticle / liquidCount / updateOilSuction) all read + write
   * the CPU typed arrays. When the GPU drives the sim those arrays must
   * still reflect the live particle state — for the HUD count, for
   * oil-suction's distance test + removal, and so the next frame's upload
   * re-seeds the GPU from a coherent snapshot.
   *
   * So each GPU frame, after the compute chain, the pos/affine/aux/flag
   * buffers are copied into 4 persistent MAP_READ buffers and mapAsync'd.
   * The result is applied into the CPU arrays at the START of the next
   * frame (the mapAsync has long since resolved across a ~16 ms gap — no
   * stall). The readback is async: the cost is PCIe bandwidth + a single
   * frame of CPU-mirror latency, both invisible. The renderer does NOT use
   * this path — draw() reads the GPU buffers directly (zero readback).
   *
   * A later pure-GPU residency model (GPU-side add/remove + compaction)
   * can replace this without touching the public API; for Stage 8 the
   * mirror keeps every game-coupled consumer correct and the game
   * fully playable.
   * -------------------------------------------------------------------- */
  function buildReadback(instance) {
    if (!instance.buffersReady) {
      try { console.log('LiquidWGPU Stage 8: particle buffers unavailable — readback mirror skipped, CPU solver stays.'); } catch (_) {}
      return;
    }
    var dev = instance.device;
    var n = instance.maxParticles;
    function mkRB(label, bytes) {
      return dev.createBuffer({
        label: label,
        size: bytes,
        usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST
      });
    }
    instance.rb = {
      pos:    mkRB('liquid.rb.pos',    n * 16),
      affine: mkRB('liquid.rb.affine', n * 16),
      aux:    mkRB('liquid.rb.aux',    n * 16),
      flag:   mkRB('liquid.rb.flag',   n * 4),
      // v15.0 — 16-byte mirror of blockMeta, piggybacked on the readback
      // cadence so instance.activeBlocks tracks the sparse working set
      // (observability only — the sim never reads it).
      meta:   mkRB('liquid.rb.meta',   16)
    };
    instance.readbackPending = false;   // a mapAsync is in flight
    instance.readbackResolved = false;  // the in-flight map has resolved
    instance.readbackCount = 0;         // particle count of the pending map
    instance.readbackReady = true;
  }

  // Copy the GPU particle buffers into the readback buffers and kick the
  // async map. count = how many particle slots to mirror back.
  function kickReadback(instance, count) {
    if (!instance.readbackReady || instance.readbackPending) return;
    if (count <= 0) return;
    if (count > instance.maxParticles) count = instance.maxParticles;
    var dev = instance.device;
    var rb = instance.rb;
    var enc = dev.createCommandEncoder({ label: 'liquid.kickReadback' });
    enc.copyBufferToBuffer(instance.buf.pos,    0, rb.pos,    0, count * 16);
    enc.copyBufferToBuffer(instance.buf.affine, 0, rb.affine, 0, count * 16);
    enc.copyBufferToBuffer(instance.buf.aux,    0, rb.aux,    0, count * 16);
    enc.copyBufferToBuffer(instance.buf.flag,   0, rb.flag,   0, count * 4);
    if (rb.meta) {
      enc.copyBufferToBuffer(instance.buf.blockMeta, 0, rb.meta, 0, 16);
    }
    instance.queue.submit([enc.finish()]);
    instance.readbackPending = true;
    instance.readbackResolved = false;
    instance.readbackCount = count;
    instance.readbackOps=[];instance.readbackOpsInvalid=false;
    instance.readbackCaptureTime = instance.simulationClock;
    // Capture identity and retain later ordered mutations so append-heavy
    // snowfall cannot starve the CPU mirror. Full uploads invalidate the map.
    instance.readbackSeq = (instance.liquid && typeof instance.liquid.getMutationSeq === 'function')
      ? instance.liquid.getMutationSeq() : 0;
    instance.readbackOpsSeq=instance.readbackSeq;
    var maps = [
      rb.pos.mapAsync(GPUMapMode.READ,    0, count * 16),
      rb.affine.mapAsync(GPUMapMode.READ, 0, count * 16),
      rb.aux.mapAsync(GPUMapMode.READ,    0, count * 16),
      rb.flag.mapAsync(GPUMapMode.READ,   0, count * 4)
    ];
    if (rb.meta) { maps.push(rb.meta.mapAsync(GPUMapMode.READ, 0, 16)); }
    Promise.all(maps).then(function () {
      instance.readbackResolved = true;
    }).catch(function () {
      // A map failure (e.g. the device went away) — drop this readback;
      // the CPU arrays keep their last state and the game stays playable.
      instance.readbackPending = false;
      instance.readbackResolved = false;
    });
  }

  // Remap a captured row set through ordered game mutations. Newly added
  // rows stay CPU-authored; edits retain their authored lanes. A bad stream
  // rejects the entire map before any mirror array is changed. This keeps
  // append-heavy snowfall from starving the CPU mirror without restoring
  // a captured row into a different particle's slot.
  function readbackSlotMap(count,liveCount,ops,flags) {
    var rows=new Int32Array(Math.max(count,liveCount)+ops.length);
    var edits=new Uint8Array(rows.length),types=new Uint8Array(rows.length);
    for(var i=0;i<count;i++){rows[i]=i;types[i]=(flags[i]&3)|((flags[i]>>4)&4);}
    var n=count,k=0;
    while(k<ops.length){
      var tag=ops[k],slot=ops[k+1];
      if(tag===1&&k+7<=ops.length){rows[n]=-1;edits[n]=0;types[n]=ops[k+5];n++;k+=7;}
      else if(tag===2&&k+2<=ops.length&&slot>=0&&slot<n&&Number.isInteger(slot)){
        n--;rows[slot]=rows[n];edits[slot]=edits[n];types[slot]=types[n];k+=2;
      }else if((tag===3||tag===4||tag===5)&&slot>=0&&slot<n&&Number.isInteger(slot)&&k+(tag===3?7:tag===5?8:4)<=ops.length){
        if(tag===4&&types[slot]===5&&ops[k+2]!==5)edits[slot]|=4;
        edits[slot]|=tag===3?1:tag===5?8:2;types[slot]=ops[k+(tag===3?5:tag===5?6:2)];k+=tag===3?7:tag===5?8:4;
      }else return null;
    }
    return n===liveCount?{rows:rows,edits:edits}:null;
  }

  function applyReadback(instance) {
    if (!instance.readbackPending) return;
    if (!instance.readbackResolved) return;   // still in flight — try later
    var rb = instance.rb;
    var count = instance.readbackCount | 0;
    var L = instance.liquid;
    try {
      var liveCount = (L && L.getCount) ? (L.getCount() | 0) : count;
      var liveSeq = (L && typeof L.getMutationSeq === 'function')
        ? L.getMutationSeq() : instance.readbackSeq;
      var ops=(instance.readbackOps||[]).slice();
      var safe=!instance.readbackOpsInvalid;
      if(liveSeq!==(instance.readbackOpsSeq===undefined?instance.readbackSeq:instance.readbackOpsSeq)){
        var pending=L&&typeof L.peekOps==='function'?L.peekOps():null;
        if(!pending||!pending.length||ops.length+pending.length>OPS_CAPACITY)safe=false;
        else for(var po=0;po<pending.length;po++)ops.push(pending[po]);
      }
      var capturedFlags=new Uint32Array(rb.flag.getMappedRange(0,count*4));
      var mapping=safe?readbackSlotMap(count,liveCount,ops,capturedFlags):null;
      if (L && L.arrays && count > 0 && mapping) {
        var a = L.arrays;
        var pos    = new Float32Array(rb.pos.getMappedRange(0, count * 16));
        var affine = new Float32Array(rb.affine.getMappedRange(0, count * 16));
        var aux    = new Float32Array(rb.aux.getMappedRange(0, count * 16));
        var flag = capturedFlags;
        // v14.4 — tally awake (neither sleeping[4] nor frozen[5]) particles
        // as we copy, so the GPU-path idle-skip in updateLiquids has a fresh
        // "is anything still moving" signal with no extra scan.
        var awake = 0, sleeping = 0, frozen = 0, fast = 0;
        for (var i = 0; i < liveCount; i++) {
          var source=mapping.rows[i],edit=mapping.edits[i];
          if(source>=0){
            var p=source*4;
            if(!(edit&8)){a.x[i]=pos[p];a.y[i]=pos[p+1];}
            if(!(edit&9)){a.vx[i]=pos[p+2];a.vy[i]=pos[p+3];}
            if(!(edit&4)){a.g00[i]=affine[p];a.g01[i]=affine[p+1];a.g10[i]=affine[p+2];a.g11[i]=affine[p+3];}
            a.density[i]=aux[p];if(!(edit&5))a.aeration[i]=aux[p+1];
            if(!edit){var f=flag[source];a.type[i]=(f&3)|((f>>4)&4);a.origin[i]=(f>>2)&3;
              a.sleeping[i]=(f>>4)&1;a.frozen[i]=(f>>5)&1;a.restFrames[i]=(f>>8)&0xffff;}
            else {a.sleeping[i]=0;a.frozen[i]=0;a.restFrames[i]=0;}
          }
          if(!a.sleeping[i]&&!a.frozen[i]){awake++;if(a.vx[i]*a.vx[i]+a.vy[i]*a.vy[i]>LIQUID_FAST_VSQ)fast++;}
          else if(a.frozen[i])frozen++;else sleeping++;
        }
        instance.awakeCount = awake;
        instance.censusSeq = liveSeq;
        instance.sleepingCount = sleeping;
        instance.frozenCount = frozen;
        instance.fastCount = fast;
        // v26.67: generation counter for hosts. A host that re-buckets
        // the mirror (the toy's buildWaterCells over up to 100k
        // particles) can skip frames where no new readback landed
        // instead of rebuilding identical data every frame.
        instance.readbackApplyGen = (instance.readbackApplyGen | 0) + 1;
        instance.readbackAppliedTime = instance.readbackCaptureTime;
      }
    } catch (_) {
      // Ignore — the unmap below still runs so the buffers are reusable.
    }
    // v15.0 — active-block stat (sparse working set) from the meta mirror.
    try {
      if (rb.meta) {
        instance.activeBlocks = new Uint32Array(rb.meta.getMappedRange(0, 16))[0];
      }
    } catch (_) {}
    try { rb.pos.unmap(); } catch (_) {}
    try { rb.affine.unmap(); } catch (_) {}
    try { rb.aux.unmap(); } catch (_) {}
    try { rb.flag.unmap(); } catch (_) {}
    try { if (rb.meta) { rb.meta.unmap(); } } catch (_) {}
    instance.readbackPending = false;
    instance.readbackResolved = false;
  }

  /* ---- Stage 8b — GPU-resident mutation ops (v24.109) ------------------
   * The fix for "the CPU mirror clobbers live water". Before this, ANY
   * particle add/remove (pond fill/drain, oil suction) re-uploaded the
   * whole CPU mirror over the resident GPU buffers. The mirror lags the
   * GPU by up to LIQUID_READBACK_EVERY frames, and during continuous
   * suction the in-flight readbacks are discarded as count-misaligned so
   * it lags far more, which meant every mutation snapped live water
   * backwards in time (visible stutter/rewind while pumping or crossing
   * pond streaming edges).
   *
   * Now the game logs every mutation as a compact op stream (liquidOps in
   * sluice.js 020-state, slot layouts documented there). Mixed edits use a
   * single-thread replay in exact CPU order; large homogeneous batches use
   * equivalent parallel appends or survivor copies against the live buffers.
   * The mutation contract stays unchanged: ADDs append CPU-authored rows, REMOVEs replicate the CPU's
   * swap-remove by moving the GPU's OWN live tail row (never mirror data),
   * POKEs/WAKEs write only the lanes the game actually changed. Live rows
   * are never regressed to mirror state, and the slot layout stays
   * bit-identical to the CPU arrays so the readback mirror keeps folding
   * cleanly.
   *
   * Fallback: if the ops pipeline is unavailable, the stream overflowed,
   * or validation fails, applyParticleOps falls back to the old full
   * re-upload (rare, defensive). Harness/self-test paths still use
   * uploadParticles directly.
   * -------------------------------------------------------------------- */
  var OPS_CAPACITY = 262144;   // f32 slots; a worst-case pond teleport (drain + fill ~21.6k particles) is ~195k

  var WGSL_OPS_REPLAY = /* wgsl */ `
struct OpsParams {
  opsLen     : u32,
  startCount : u32,
  _pad0      : u32,
  _pad1      : u32,
};
@group(0) @binding(0) var<uniform> op : OpsParams;
@group(0) @binding(1) var<storage, read_write> pos : array<vec4<f32>>;
@group(0) @binding(2) var<storage, read_write> affine : array<vec4<f32>>;
@group(0) @binding(3) var<storage, read_write> aux : array<vec4<f32>>;
@group(0) @binding(4) var<storage, read_write> flag : array<u32>;
@group(0) @binding(5) var<storage, read> ops : array<f32>;

// Single-thread sequential replay: op order IS the CPU mutation order, so
// the GPU ends the pass with the same slot layout as the CPU arrays.
// Indices/types ride as f32 (exact for ints below 2^24; counts cap at 40k).
@compute @workgroup_size(1)
fn main() {
  var cnt : u32 = op.startCount;
  var k : u32 = 0u;
  loop {
    if (k >= op.opsLen) { break; }
    let tag = u32(ops[k]);
    if (tag == 1u) {            // ADD: append a freshly spawned row
      pos[cnt] = vec4<f32>(ops[k + 1u], ops[k + 2u], ops[k + 3u], ops[k + 4u]);
      affine[cnt] = vec4<f32>(0.0, 0.0, 0.0, 0.0);
      aux[cnt] = vec4<f32>(${LIQUID_DENSITY.toFixed(1)}, 0.0, 0.0, 0.0);
      flag[cnt] = (u32(ops[k + 5u]) & 3u) | ((u32(ops[k + 5u]) & 4u) << 4u) | ((u32(ops[k + 6u]) & 3u) << 2u);
      cnt = cnt + 1u;
      k = k + 7u;
    } else if (tag == 2u) {     // REMOVE: swap-remove, moving the LIVE tail row
      let i = u32(ops[k + 1u]);
      cnt = cnt - 1u;
      if (i < cnt) {
        pos[i] = pos[cnt];
        affine[i] = affine[cnt];
        aux[i] = aux[cnt];
        flag[i] = flag[cnt];
      }
      k = k + 2u;
    } else if (tag == 5u) {     // RELOCATE: move one conserved native parcel
      let i = u32(ops[k + 1u]);
      pos[i] = vec4<f32>(ops[k + 2u], ops[k + 3u], ops[k + 4u], ops[k + 5u]);
      affine[i] = vec4<f32>(0.0);
      aux[i] = vec4<f32>(aux[i].x, 0.0, 0.0, 0.0);
      flag[i] = (u32(ops[k + 6u]) & 3u) | ((u32(ops[k + 6u]) & 4u) << 4u) | ((u32(ops[k + 7u]) & 3u) << 2u);
      k = k + 8u;
    } else if (tag == 3u) {     // POKE: suction nudge (vx/vy + aeration + wake)
      let i = u32(ops[k + 1u]);
      pos[i] = vec4<f32>(pos[i].x, pos[i].y, ops[k + 2u], ops[k + 3u]);
      aux[i] = vec4<f32>(aux[i].x, ops[k + 4u], aux[i].z, aux[i].w);
      flag[i] = (u32(ops[k + 5u]) & 3u) | ((u32(ops[k + 5u]) & 4u) << 4u) | ((u32(ops[k + 6u]) & 3u) << 2u);
      k = k + 7u;
    } else if (tag == 4u) {     // WAKE: clear sleeping + restFrames
      let i = u32(ops[k + 1u]);
      if (((flag[i]&3u)|((flag[i]>>4u)&4u)) == 5u && u32(ops[k+2u]) != 5u) { affine[i]=vec4f(0.);aux[i].y=0.; }
      flag[i] = (u32(ops[k + 2u]) & 3u) | ((u32(ops[k + 2u]) & 4u) << 4u) | ((u32(ops[k + 3u]) & 3u) << 2u);
      k = k + 4u;
    } else {                    // corrupt tag (CPU validates; never expected)
      break;
    }
  }
}
`;

  // Batched appends have distinct destinations and consume only authored rows.
  // For pure swap-removals, surviving changed rows always come from the old
  // tail at or above finalCount. That source range is disjoint from every
  // destination, so all live GPU rows can be copied in parallel without a
  // stale CPU mirror, temporary particle buffers, or order-dependent races.
  var WGSL_OPS_PARALLEL = WGSL_OPS_REPLAY + /* wgsl */ `
@compute @workgroup_size(256)
fn appendRows(@builtin(global_invocation_id) id:vec3u) {
  let k=id.x*7u;
  if(k>=op.opsLen){return;}
  let cnt=op.startCount+id.x;
  pos[cnt]=vec4f(ops[k+1u],ops[k+2u],ops[k+3u],ops[k+4u]);
  affine[cnt]=vec4f(0.);
  aux[cnt]=vec4f(${LIQUID_DENSITY.toFixed(1)},0.,0.,0.);
  flag[cnt]=(u32(ops[k+5u])&3u)|((u32(ops[k+5u])&4u)<<4u)|((u32(ops[k+6u])&3u)<<2u);
}
@compute @workgroup_size(256)
fn removeRows(@builtin(global_invocation_id) id:vec3u) {
  let i=id.x;
  if(i>=op._pad0){return;}
  let source=u32(ops[i]);
  if(source==i){return;}
  pos[i]=pos[source];
  affine[i]=affine[source];
  aux[i]=aux[source];
  flag[i]=flag[source];
}
`;
  function buildParallelOps(instance,bgl) {
    var dev=instance.device,token={},scopeOpen=false,append,remove;
    instance.opsParallelRequest=token;instance.opsParallel=null;
    instance.opsParallelError=null;instance.opsParallelReady=Promise.resolve(false);
    function failed(error){
      if(instance.opsParallelRequest===token)instance.opsParallelError=String(error&&error.message||error).slice(0,240);
      return false;
    }
    try {
      dev.pushErrorScope('validation');scopeOpen=true;
      var module=dev.createShaderModule({code:WGSL_OPS_PARALLEL});
      var layout=dev.createPipelineLayout({bindGroupLayouts:[bgl]});
      function compile(entry,label){
        var descriptor={label:label,layout:layout,compute:{module:module,entryPoint:entry}};
        return dev.createComputePipelineAsync?dev.createComputePipelineAsync(descriptor):Promise.resolve(dev.createComputePipeline(descriptor));
      }
      append=compile('appendRows','liquid.opsAppend');remove=compile('removeRows','liquid.opsRemove');
      var validation=dev.popErrorScope();scopeOpen=false;
      instance.opsParallelReady=Promise.all([append,remove,validation]).then(function(results){
        if(results[2])return failed(results[2]);
        if(instance.opsParallelRequest!==token||instance.device!==dev)return false;
        instance.opsParallel={append:results[0],remove:results[1]};return true;
      }).catch(failed);
    }catch(error){
      if(append&&append.catch)append.catch(function(){});
      if(remove&&remove.catch)remove.catch(function(){});
      if(scopeOpen)dev.popErrorScope().catch(function(){});
      failed(error);
    }
  }

  function buildOpsPipeline(instance) {
    if (!instance.buffersReady) return;
    var dev = instance.device;
    var bgl = dev.createBindGroupLayout({
      label: 'liquid.opsBGL',
      entries: [
        { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } }
      ]
    });
    instance.opsBuf = dev.createBuffer({
      label: 'liquid.ops',
      size: OPS_CAPACITY * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
    });
    instance.opsParamsBuf = dev.createBuffer({
      label: 'liquid.opsParams',
      size: 16,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
    });
    instance.opsHost = new Float32Array(OPS_CAPACITY);
    instance.opsParamsHost = new Uint32Array(4);
    queuePipeline(instance, instance, 'opsPipe', {
      label: 'liquid.opsReplay',
      layout: dev.createPipelineLayout({ bindGroupLayouts: [bgl] }),
      compute: {
        module: dev.createShaderModule({ code: WGSL_OPS_REPLAY }),
        entryPoint: 'main'
      }
    }, 'opsReady');
    instance.opsBG = dev.createBindGroup({
      label: 'liquid.opsBG',
      layout: bgl,
      entries: [
        { binding: 0, resource: { buffer: instance.opsParamsBuf } },
        { binding: 1, resource: { buffer: instance.buf.pos } },
        { binding: 2, resource: { buffer: instance.buf.affine } },
        { binding: 3, resource: { buffer: instance.buf.aux } },
        { binding: 4, resource: { buffer: instance.buf.flag } },
        { binding: 5, resource: { buffer: instance.opsBuf } }
      ]
    });
    instance.opsReady = true;
    buildParallelOps(instance,bgl);
  }

  // Drop any pending op stream without applying it. Used right after a
  // FULL upload, which already pushed the complete CPU truth (replaying
  // the same ops on top of it would double-apply them).
  function discardPendingOps(instance) {
    var L = instance.liquid;
    if (L && typeof L.takeOps === 'function') {
      var o = L.takeOps();
      if (o) o.length = 0;
    }
  }

  // Apply the game's pending mutation ops to the resident GPU buffers.
  // Returns the new live count. Falls back to a full uploadParticles when
  // the ops path is unavailable or the stream fails validation.
  function applyMaterialParticleOps(instance, ops, target) {
    // Carried material volume is resident state. Validate the complete log
    // before writing any chunk, so a late corrupt op cannot partly apply.
    if (!Array.isArray(ops) || !instance.opsReady || !Number.isInteger(target) || target < 0 || target > instance.maxParticles) {
      throw new Error('Water material mutation log is unavailable.');
    }
    var count = instance.uploadedCount;
    if (!Number.isInteger(count) || count < 0 || count > instance.maxParticles) {
      throw new Error('Water resident particle count is invalid.');
    }
    var length = ops.length;
    if (!Number.isSafeInteger(length) || length < 0 || (!length && instance.liquid.getMutationSeq() !== instance.lastUploadSeq)) {
      throw new Error('Water material mutation log is incomplete.');
    }
    var chunks = [], start = 0, startCount = count, cursor = 0;
    function integer(value, low, high) {
      return Number.isInteger(value) && value >= low && value <= high;
    }
    while (cursor < length) {
      var tag = ops[cursor];
      var size = tag === 1 || tag === 3 ? 7 : tag === 2 ? 2 : tag === 4 ? 4 : tag === 5 ? 8 : 0;
      if (!size || cursor + size > length) throw new Error('Water material mutation log is truncated or corrupt.');
      for (var field = cursor; field < cursor + size; field++) {
        if (!Number.isFinite(ops[field]) || !Number.isFinite(Math.fround(ops[field]))) {
          throw new Error('Water material mutation contains a nonfinite value.');
        }
      }
      if (cursor + size - start > OPS_CAPACITY) {
        chunks.push({start:start, end:cursor, count:startCount});
        start = cursor; startCount = count;
      }
      if (tag === 1) {
        if (count >= instance.maxParticles || !integer(ops[cursor + 5], 0, 5) || !integer(ops[cursor + 6], 0, 3)) {
          throw new Error('Water material add operation is invalid.');
        }
        count++;
      } else {
        if (!integer(ops[cursor + 1], 0, count - 1)) throw new Error('Water material particle index is invalid.');
        if (tag === 2) count--;
        else {
          var typeOffset = tag === 3 ? 5 : tag === 5 ? 6 : 2;
          if (!integer(ops[cursor + typeOffset], 0, 5) || !integer(ops[cursor + typeOffset + 1], 0, 3)) {
            throw new Error('Water material edit flags are invalid.');
          }
        }
      }
      cursor += size;
    }
    if (count !== target) throw new Error('Water material mutation count differs from the host.');
    if (cursor > start) chunks.push({start:start, end:cursor, count:startCount});
    if (instance.readbackPending && !instance.readbackOpsInvalid) {
      if (instance.readbackOps.length + length > OPS_CAPACITY) instance.readbackOpsInvalid = true;
      else for (var row = 0; row < length; row++) instance.readbackOps.push(ops[row]);
      instance.readbackOpsSeq = instance.liquid.getMutationSeq();
    }
    chunks.forEach(function (chunk) {
      var size = chunk.end - chunk.start;
      for (var i = 0; i < size; i++) instance.opsHost[i] = ops[chunk.start + i];
      instance.queue.writeBuffer(instance.opsBuf, 0, instance.opsHost, 0, size);
      var params = instance.opsParamsHost;
      params[0] = size; params[1] = chunk.count; params[2] = 0; params[3] = 0;
      instance.queue.writeBuffer(instance.opsParamsBuf, 0, params);
      var encoder = instance.device.createCommandEncoder({label:'liquid.materialOpsReplay'});
      var pass = encoder.beginComputePass({label:'liquid.materialOpsReplay'});
      pass.setPipeline(instance.opsPipe); pass.setBindGroup(0, instance.opsBG);
      pass.dispatchWorkgroups(1); pass.end();
      // Submit before the next write to this shared buffer and uniform.
      instance.queue.submit([encoder.finish()]);
    });
    ops.length = 0;
    instance.uploadedCount = target;
    return target;
  }

  function applyParticleOps(instance) {
    var L = instance.liquid;
    var target = L.getCount() | 0;
    if (target > instance.maxParticles) target = instance.maxParticles;
    var ops = (typeof L.takeOps === 'function') ? L.takeOps() : null;
    if (instance.pressureModel && instance.pressureModel.enabled && instance.pressureModel.preserveMaterialState) {
      return applyMaterialParticleOps(instance, ops, L.getCount());
    }
    if (!ops || !instance.opsReady) {
      if (ops) ops.length = 0;
      return uploadParticles(instance, true);
    }
    // CPU dry-walk: validate tags + indices and confirm the stream lands
    // exactly on the live CPU count. Any surprise means the log is not a
    // faithful delta (a mutator that bumped the seq without logging, an
    // overflow, corruption), so fall back to the full re-seed.
    var cnt = instance.uploadedCount | 0;
    var n = ops.length | 0;
    var k = 0, ok = (n <= OPS_CAPACITY), homogeneous = n ? ops[0] : 0;
    while (ok && k < n) {
      var tag = ops[k];
      if(tag!==homogeneous)homogeneous=0;
      if (tag === 1) {
        if (cnt >= instance.maxParticles) { ok = false; break; }
        cnt++; k += 7;
      } else if (tag === 2) {
        if (!(ops[k + 1] >= 0 && ops[k + 1] < cnt)) { ok = false; break; }
        if(Math.floor(ops[k+1])!==ops[k+1])homogeneous=0;
        cnt--; k += 2;
      } else if (tag === 3) {
        if (!(ops[k + 1] >= 0 && ops[k + 1] < cnt)) { ok = false; break; }
        k += 7;
      } else if (tag === 4) {
        if (!(ops[k + 1] >= 0 && ops[k + 1] < cnt)) { ok = false; break; }
        k += 4;
      } else if (tag === 5) {
        if (!(ops[k + 1] >= 0 && ops[k + 1] < cnt)) { ok = false; break; }
        k += 8;
      } else { ok = false; break; }
    }
    if (!ok || k !== n || cnt !== target) {
      ops.length = 0;
      return uploadParticles(instance, true);
    }
    if(instance.readbackPending&&!instance.readbackOpsInvalid){
      if(instance.readbackOps.length+n>OPS_CAPACITY)instance.readbackOpsInvalid=true;
      else for(var ro=0;ro<n;ro++)instance.readbackOps.push(ops[ro]);
      if(!n&&L.getMutationSeq()!==instance.readbackOpsSeq)instance.readbackOpsInvalid=true;
      instance.readbackOpsSeq=L.getMutationSeq();
    }
    if (n > 0) {
      var pipe=instance.opsPipe,label='liquid.opsReplay',groups=1,words=n;
      var parallel=instance.opsParallel;
      if(parallel&&homogeneous===1&&n>=64*7){
        pipe=parallel.append;label='liquid.opsAppend';groups=Math.ceil((n/7)/256);
        instance.opsHost.set(ops);
      }else if(parallel&&homogeneous===2&&n>=64*2&&instance.uploadedCount<=OPS_CAPACITY){
        // Exact CPU identity remap, with no CPU position/velocity uploads.
        var mapping=instance.opsHost,remaining=instance.uploadedCount;
        for(var mi=0;mi<remaining;mi++)mapping[mi]=mi;
        for(var oi=0;oi<n;oi+=2)mapping[ops[oi+1]]=mapping[--remaining];
        var changed=false;
        for(var di=0;di<target;di++)if(mapping[di]!==di){changed=true;break;}
        pipe=parallel.remove;label='liquid.opsRemove';words=target;
        groups=changed?Math.ceil(target/256):0;
      }else instance.opsHost.set(ops);
      if(groups){
        instance.queue.writeBuffer(instance.opsBuf,0,instance.opsHost,0,words);
        var u=instance.opsParamsHost;
        u[0]=n>>>0;u[1]=instance.uploadedCount>>>0;u[2]=target>>>0;u[3]=0;
        instance.queue.writeBuffer(instance.opsParamsBuf,0,u);
        var enc=instance.device.createCommandEncoder({label:label});
        var pass=enc.beginComputePass({label:label});
        pass.setPipeline(pipe);pass.setBindGroup(0,instance.opsBG);pass.dispatchWorkgroups(groups);pass.end();
        instance.queue.submit([enc.finish()]);
      }
    }
    ops.length = 0;
    instance.uploadedCount = target;
    return target;
  }

  /* ---- Stage 8 — the live per-frame GPU sim step ----------------------
   * runFrame is what instance.update(dt) calls. It mirrors the CPU
   * updateLiquids structure: honour the dt clamp + the single-substep
   * model, then run the full GPU chain in place of the CPU
   * P2G/pressure/grid/G2P/move pipeline.
   *
   *   1. applyReadback   — fold last frame's GPU state into the CPU arrays
   *                        (the public-API mirror; oil-suction reads it).
   *   2. updateOilSuction— the game's CPU hook: pump intake. It reads the
   *                        mirrored positions, removes sucked oil from the
   *                        CPU arrays + updates oilGallons. Runs CPU-side
   *                        so the agreed particle count stays the CPU
   *                        liquidCount (item 4 — oil suction stays here).
   *   3. applyParticleOps— replay the game's mutation-op stream against
   *                        the resident GPU buffers when the CPU set
   *                        changed (v24.109, Stage 8b); a FULL
   *                        uploadParticles re-seed happens only on first
   *                        seed or as the defensive fallback.
   *   4. writeGameParams — push the live player / rocket / explosion state
   *                        for the grid-update wakes + collide miner test.
   *   5. computeGridBounds / computeTerrainBounds / uploadTerrainMask.
   *   6. buildGrid -> P2G -> grid2 (clearDV/pressure/gridUpdate+wakes) ->
   *      G2P -> collide (terrain + miner).
   *   7. kickReadback    — start the async copy-back for next frame.
   *
   * dt handling mirrors updateLiquids: ignore non-finite / tiny dt, clamp
   * to 0.05 s, one substep. A thrown error anywhere flips simActive false
   * (the caller wrapper) so the CPU solver takes over from the next frame.
   * -------------------------------------------------------------------- */
  // Deposited snow keeps its own velocity in both flight and piles. Only
  // compressive grain contacts exchange momentum; there is no grid-velocity
  // averaging or GPU-to-CPU flight handoff.
  // In a mixed scene keep a local waterline for every 2x2 block of
  // solver cells. Rows stay independent, so a pool above a tunnel can't
  // hold up snow in the tunnel. Both grain predictors read the same field.
  var WGSL_SNOW_WATER = /* wgsl */ `
struct SnowWaterCell { count:atomic<u32>, surface:atomic<u32> };
@group(0) @binding(21) var<storage,read_write> snowWater:array<SnowWaterCell>;
fn waterColumn(p:vec2f)->vec2f {
  return (p-airParams.water.xy)/5.;
}
fn wetGrain(old:vec2f, next:vec2f, v:vec2f, dt:f32)->vec4f {
  let probe=waterColumn(next+vec2f(0.,1.35));
  let c=floor(probe);
  if(any(c<vec2f(0.))||any(c>=airParams.water.zw)){return vec4f(next,v);}
  let key=u32(c.y)*u32(airParams.water.z)+u32(c.x);
  if(atomicLoad(&snowWater[key].count)<2u){return vec4f(next,v);}
  // A wave may have covered this row since the previous step. Follow
  // the next row up as well so a buried grain can resurface.
  let width=u32(airParams.water.z);
  let above=key>=width && atomicLoad(&snowWater[key-width].count)>=2u;
  let packed=atomicLoad(&snowWater[select(key,key-width,above)].surface);
  let level=airParams.water.y+c.y*5.+select(5.,0.,above)-f32(packed>>16u)/1024.-1.35;
  if(next.y<level){return vec4f(next,v);}
  // Cancel sinking, rise gently if overtaken by a wave, and entrain
  // tangential motion. A grain can still lift free under its own momentum.
  let drift=f32(packed&65535u)/128.-256.;
  let vx=mix(v.x,drift,min(1.,dt*22.));
  return vec4f(next.x+(vx-v.x)*dt,min(next.y,max(level,old.y-120.*dt)),vx,min(v.y,0.));
}
`;
  var WGSL_SNOW_GRAINS = WGSL_GAME_PARAMS + /* wgsl */ `
struct GrainParams { rect:vec4f, domain:vec4f, wind:vec4f, rig:vec4f, water:vec4f, tread:vec4f, shoe:vec4f, shaftX:f32 };
struct GrainGrid { count:u32, width:u32, height:u32, ox:u32, oy:u32, cells:u32, dt:f32, inv:f32,
  cols:f32, tile:f32, rows:f32, spare:f32, tx:u32, ty:u32, tw:u32, th:u32, region:vec4f };
@group(0) @binding(0) var<uniform> gp:GrainGrid;
@group(0) @binding(1) var<uniform> airParams:GrainParams;
@group(0) @binding(2) var<storage,read_write> pos:array<vec4f>;
@group(0) @binding(3) var<storage,read> before:array<vec4f>;
@group(0) @binding(4) var<storage,read_write> aux:array<vec4f>;
@group(0) @binding(5) var<storage,read_write> flag:array<u32>;
@group(0) @binding(6) var<storage,read_write> affine:array<vec4f>;
@group(0) @binding(7) var<storage,read> cellCount:array<u32>;
@group(0) @binding(8) var<storage,read> cellStart:array<u32>;
@group(0) @binding(9) var<storage,read> sortedIdx:array<u32>;
@group(0) @binding(10) var air:texture_2d<f32>;
@group(0) @binding(11) var<uniform> gameP:GameParams;

// Spatial work dispatch preserves particle IDs and neighbor traversal order.
@group(0) @binding(12) var<uniform> snowSpatial:vec4u;
@group(0) @binding(13) var<storage,read_write> snowCellMotion:array<atomic<u32>>;
@group(0) @binding(14) var<storage,read> snowCellOf:array<u32>;
` + WGSL_SNOW_WATER + /* wgsl */ `
@compute @workgroup_size(256)
fn waterSurface(@builtin(global_invocation_id) id:vec3u) {
  let i=id.x;if(i>=gp.count){return;}
  // Type 0 only, including sleeping water. Skip frozen and off-grid particles.
  if((flag[i]&99u)!=0u){return;}
  let p=pos[i];let q=waterColumn(p.xy);let c=floor(q);
  if(any(c<vec2f(0.))||any(c>=airParams.water.zw)){return;}
  let key=u32(c.y)*u32(airParams.water.z)+u32(c.x);
  // The top particle wins, together with its horizontal velocity.
  let height=u32(round((1.-fract(q.y))*5120.));
  let drift=u32(clamp(p.z*128.+32768.,0.,65535.));
  atomicAdd(&snowWater[key].count,1u);
  atomicMax(&snowWater[key].surface,(height<<16u)|drift);
}
fn isSnow(fl:u32)->bool { return ((fl&3u)|((fl>>4u)&4u))==5u; }
// Same moving curl field as the weather particles. Evaluate at each
// grain, including grains blown back into the sky by a nozzle or gust.
fn driftCorner(c:vec2i,seed:u32)->f32 {
  var n=(bitcast<u32>(c.x)*374761393u)^(bitcast<u32>(c.y)*668265263u)^(seed*1274126177u);
  n=(n^(n>>13u))*1274126177u;
  return f32(n^(n>>16u))/4294967296.;
}
fn snowCurl(p:vec2f,seed:u32)->vec2f {
  let i=vec2i(floor(p));let uv=fract(p);let f=uv*uv*(3.-2.*uv);
  let a=driftCorner(i,seed);let b=driftCorner(i+vec2i(1,0),seed);
  let c=driftCorner(i+vec2i(0,1),seed);let d=driftCorner(i+vec2i(1,1),seed);
  return 6.*uv.yx*(1.-uv.yx)*vec2f(c-a+(a-b-c+d)*f.x,a-b-(a-b-c+d)*f.y);
}
fn snowBreeze(xy:vec2f,size:f32,exposure:f32,speed:f32)->vec2f {
  let w=airParams.wind.x;let t=airParams.wind.y;let travel=airParams.rig.w;
  if(airParams.rig.z<=0.) { return vec2f(w+12.*sin(t*.43+xy.y*.006),0.); }
  let alt=airParams.rig.z-xy.y;
  if(alt< -12.){return vec2f(0.);}
  let s=abs(w);
  var breeze=vec2f(w,0.)+(31.+s*.285)*snowCurl((xy+vec2f(-travel*.79-13.*t,11.*t))/148.,659u)
      +(22.+s*.14)*snowCurl((xy+vec2f(-travel-9.*t,-16.*t))/54.,233u)
      +(9.+s*.045)*snowCurl((xy+vec2f(-travel*.92+19.*t,17.*t))/22.,914u);
  // Loose crests scour before packed snow. Wind stress can send a
  // light grain hopping. Once aloft, inertia carries it past the crest.
  let stress=abs(breeze.x)*exposure;
  let shear=smoothstep(58.+size*58.,173.+size*58.,stress);
  let free=max(smoothstep(10.,42.,alt),smoothstep(19.,70.,speed));
  let lift=clamp(1.-alt/27.,0.,1.)*shear*(105.-size*48.);
  let drag=mix(.09+.72*shear,1.,free)*smoothstep(-12.,4.,alt);
  return vec2f(breeze.x*drag,breeze.y*drag-lift);
}
fn grainOutsideRegion(p:vec2f)->bool {
  return p.x<gp.region.x||p.x>gp.region.z||p.y<gp.region.y||p.y>gp.region.w;
}
fn flowAt(p:vec2f)->vec3f {
  let q=(p-airParams.rect.xy)/airParams.rect.z-vec2f(.5);
  if (airParams.domain.w<.5 || any(q<vec2f(0.)) || any(q>=airParams.domain.xy-vec2f(1.))) { return vec3f(0.); }
  let c=vec2i(floor(q));let f=fract(q);
  return mix(mix(textureLoad(air,c,0).xyw,textureLoad(air,c+vec2i(1,0),0).xyw,f.x),
    mix(textureLoad(air,c+vec2i(0,1),0).xyw,textureLoad(air,c+vec2i(1,1),0).xyw,f.x),f.y);
}
@compute @workgroup_size(256)
fn predict(@builtin(global_invocation_id) id:vec3u) {
  let i=id.x;if(i>=gp.count){return;}let fl=flag[i];if(!isSnow(fl)||(fl&32u)!=0u){return;}
  let p=pos[i];if(grainOutsideRegion(p.xy)){return;}var size=affine[i].w;
  if(size<.3||size>1.){
    var h=(bitcast<u32>(i32(floor(p.x*16.)))*73856093u) ^ (bitcast<u32>(i32(floor(p.y*16.)))*19349663u);
    h=(h^(h>>13u))*1274126177u;size=.3+.7*f32(h&65535u)/65535.;affine[i].x=1.;
  }
  let dt=airParams.rect.w;let flow=flowAt(p.xy);
  // The valley shares grain contacts between snow and shore sand.
  // Denser grains get less wind drag and sink through water. Other
  // hosts have no valley datum and keep their own material rules.
  let sand=airParams.rig.z>0. && ((fl>>2u)&3u)==2u;
  let fall=select(32.+size*42.,175.+size*60.,sand);let drag=600./fall;
  let exposure=clamp(affine[i].x,0.,1.);
  let wind=snowBreeze(p.xy,size,exposure,length(p.zw));
  // A grain held by neighbours needs enough shear to break free.
  // The contact solve already measures local packing (1 for a lone
  // crystal). Apply the yield threshold only to the exhaust and its
  // fading wake. Once loose, a grain travels with the full eddy.
  var jet=vec2f(flow.x,flow.y-flow.z);
  if(airParams.rig.z>0. && !sand && airParams.domain.w>.5 && gameP.rigMeta.w<=0.){
    let packed=smoothstep(1.7,3.65,aux[i].x)*(1.-smoothstep(12.,64.,length(p.zw)));
    let shear=length(jet)*exposure;
    let resistance=packed*(215.+105.*size);
    jet*=max(0.,1.-resistance/max(1.,shear));
  }
  var airMotion=wind+jet;
  // Detached powder feels the air moving round the cab. Grounded
  // grains use the shoe pressure and contact solve below instead.
  if(!sand && gameP.player.x>.5 && airParams.rig.z>0. && aux[i].x<2.4){
    let rel=p.xy-(gameP.rigBounds.xy+gameP.rigBounds.zw)*.5;
    let d2=dot(rel,rel);
    if(d2<1444. && dot(gameP.counts.zw,gameP.counts.zw)>576.){
      let u=gameP.counts.zw-wind;
      let r2=max(90.,d2);
      let gain=min(.92,175./r2)*(1.-d2/1444.)*(1.-smoothstep(1.1,2.4,aux[i].x));
      airMotion+=(rel*(2.*dot(rel,u)/r2)-u)*gain;
    }
  }
  let terminal=airMotion*select(exposure,exposure*.32,sand)+vec2f(0.,fall);
  let keep=exp(-drag*dt);var velocity=terminal+(p.zw-terminal)*keep;
  // Integrate the same continuous force through the entire step.
  var next=p.xy+terminal*dt+(p.zw-terminal)*(1.-keep)/drag;
  // Friction from the last few links, where the belt leaves the bed.
  // A loose grain picks up part of the slip velocity as the link turns.
  // Once it separates, air, gravity and neighboring grains take over.
  // The last two hull vertices are the track contacts. Read the same
  // substep pose as the water and keep the loaded end in front on a skid.
  var tread=airParams.tread;
  var shoe=airParams.shoe;
  if(shoe.z>0. && gameP.rigMeta.x>=3.){
    let n=u32(gameP.rigMeta.x);
    let a=gameP.rigPts[n-1u].xy;
    let b=gameP.rigPts[n-2u].xy;
    let forward=dot(b-a,shoe.xy-tread.xy)>0.;
    tread=vec4f(select(b,a,forward),tread.zw);
    shoe=vec4f(select(a,b,forward),shoe.zw);
  }
  let offset=p.xy-tread.xy;
  // Use the actual moving shoe. Only touching, bedded grains pick up
  // pressure. Their neighbours carry it out of the patch by contact.
  let rel=p.xy-shoe.xy;
  // Snow stores a little recoverable strain in the grain's otherwise
  // unused second affine lane. Sand rearranges at full grain size.
  var strain=select(0.,clamp(affine[i].y,0.,.065),airParams.rig.z>0. && !sand);
  var load=0.;
  if(shoe.z>0. && dot(rel,rel)<740. && aux[i].x>1.45){
    let belt=shoe.xy-tread.xy;
    let span=max(1.,length(belt));
    let along=belt/span;
    let down=vec2f(-along.y,along.x)*sign(along.x);
    let u=dot(rel,along);
    let depth=dot(rel,down);
    let dense=smoothstep(1.45,3.1,aux[i].x);
    // Dense snow spreads the load over several layers. Sand locks
    // quickly under pressure and rolls mostly in the upper few rows.
    let reach=select(11.,5.5,sand);
    let skin=1.-smoothstep(0.,reach,abs(depth-1.5));
    // The compressed wedge ahead of the front roller can only run
    // as far as there is supporting material. Sand slips locally.
    let width=min(tread.w,select(16.,7.5,sand));
    let nose=(1.-smoothstep(0.,max(.01,width),abs(u-.35)))*smoothstep(-5.,-1.,u);
    let contact=skin*dense;
    if(!sand){
      let pad=1.-smoothstep(0.,3.,max(u,-span-u));
      let squeeze=1.-smoothstep(1.,15.,depth);
      let work=min(1.,(tread.z+shoe.w*dt)/120.);
      load=.065*work*pad*squeeze*dense*shoe.z*smoothstep(-2.,1.,depth);
    }
    if(contact>.001){
      let speed=tread.z;
      let approach=max(0.,speed-dot(velocity,along));
      let rate=contact*nose*shoe.z*min(1.,speed/110.);
      let shove=approach*(1.-exp(-dt*rate*select(24.,48.,sand)));
      // Loose snow takes some of the load vertically. Sand is much
      // less compressible and sheds its load through lateral slip.
      let pores=1.-smoothstep(3.3,4.9,aux[i].x);
      // Compression closes voids below the track. Ahead of the roller
      // the reaction turns outward along the free surface. No lift is
      // added to unconnected grains or prescribed by a wave timer.
      let outward=smoothstep(.5,5.,u)*smoothstep(-6.,-1.,-depth);
      let normal=mix(pores*select(.55,.08,sand),select(-.46,-.21,sand),outward);
      var change=along*shove+down*(shove*normal);
      if(shoe.w>0.){
        let heel=clamp(1.+2.*u/span,-1.,1.);
        // Pressure vents out from both track ends. Loose edge snow
        // fans upward while the packed center takes the landing.
        let edge=max(u,-span-u);
        let face=1.-smoothstep(0.,select(8.,4.,sand),edge);
        let pressure=min(48.,dt*shoe.w)*contact*face;
        let spill=smoothstep(-1.,2.2,edge)*pores;
        let squeeze=mix(select(.72,.16,sand),select(-1.5,-.36,sand),spill);
        change+=pressure*(along*heel*select(.94,.72,sand)+down*pores*squeeze);
      }
      velocity+=change;next+=change*dt;
    }
  }
  // In a one-tile cut, powder squeezed out at a roller has only the
  // narrow space along the cab to escape into. Turn the flow up the wall
  // and back over the shoulder. Use the swept speed, even on touchdown.
  // Limit the approach to that speed so a stopped rig cannot pump snow.
  if(airParams.shaftX>0. && !sand && gameP.player.x>.5 && gameP.counts.w>4. &&
     abs(p.x-airParams.shaftX)<gp.tile*.5){
    let arm=p.xy-vec2f(gameP.player.y+PLAYER_W*.5,gameP.rigBounds.w);
    if(arm.y> -27. && arm.y<10.){
      let edge=abs(arm.x);
      let flank=smoothstep(5.,10.,edge);
      let wrap=smoothstep(7.,23.,-arm.y);
      let spread=clamp(arm.x*.33,-1.,1.);
      let press=1.-smoothstep(2.,10.,arm.y);
      let weight=press*(1.-smoothstep(17.,27.,-arm.y));
      // Light, exposed crystals outrun the packed bank on impact.
      // The same grain then slows in the air and falls back into the cut.
      let spray=exposure*(1.-smoothstep(.39,.76,size));
      let slip=mix(.50,1.23,1.-size)+1.3*spray;
      let speed=min(405.,min(255.,gameP.counts.w)*slip);
      let outflow=spread*(1.-flank-.88*wrap);
      let lift=flank*(1.-wrap*.73)*smoothstep(-5.,3.,-arm.y);
      let flowDir=vec2f(outflow,-lift);
      let change=flowDir*max(0.,speed-dot(velocity,flowDir))*(1.-exp(-dt*weight*84.));
      velocity+=change;next+=change*dt;
    }
  }
  // The slower unloading rate allows a shallow recovery behind the
  // machine. Only the contact solver moves grains as the spacing opens.
  if(strain>0. || load>0.){
    strain+=(load-strain)*(1.-exp(-dt*select(8.,38.,load>strain)));
    if(strain<.0001){strain=0.;}
  }
  if(tread.z>8. && dot(offset,offset)<26.){
    let speed=tread.z;
    let along=normalize(shoe.xy-tread.xy);
    let down=vec2f(-along.y,along.x)*sign(along.x);
    let back=-dot(offset,along);
    let gap=dot(offset,down);
    let grip=max(0.,1.-abs(gap-1.)*.51)*max(0.,1.-abs(back-.65)*.31);
    let curl=smoothstep(-.6,2.2,back);
    let slip=-speed*(along*.35+down*(.68*curl));
    let transfer=1.-exp(-dt*grip*select(92.,46.,sand)*(.4+.9*size));
    let change=(slip-velocity)*transfer;
    velocity+=change;next+=change*dt;
  }
  for(var e=0u;e<u32(gameP.counts.y);e++){
    let ex=gameP.explos[e];let delta=p.xy-ex.xy;let d2=dot(delta,delta);let radius=ex.z*1.15;
    if(gameP.waves[e].y>0.){
      if(d2<ex.z*ex.z){
        let kick=chargePush(e,delta,velocity,dt,select(2.-size,-.55,sand));
        velocity+=kick;next+=kick*dt;
      }
      continue;
    }
    if(d2<=.0001||d2>=radius*radius){continue;}
    let distance=sqrt(d2);let scale=(1.-distance/radius)*dt;
    let blast=delta/distance*ex.w*scale-vec2f(0.,90.*scale);
    velocity+=blast;next+=blast*dt;
  }
  next=clamp(next,vec2f(1.,-400.*gp.tile),vec2f(gp.cols*gp.tile-1.,(gp.rows+1.)*gp.tile));
  if(airParams.water.z>0.){
    let wet=wetGrain(p.xy,next,velocity,dt);
    if(!sand){next=wet.xy;velocity=wet.zw;}
    else if(wet.y<next.y){
      // Water entrains the grain sideways and resists settling.
      let dragV=vec2f(wet.z,velocity.y/(1.+18.*dt));
      next+=(dragV-velocity)*dt;velocity=dragV;
    }
  }
  pos[i]=vec4f(next,velocity);aux[i]=vec4f(aux[i].x,0.,p.xy);
  affine[i]=vec4f(exposure,strain,0.,size);flag[i]=fl&~0x00ffff10u;
}
// Bound displacement beyond each original grid cell. Contact passes keep
// the original grid membership, so current-distance stencil trimming alone
// would miss grains moved by an earlier terrain or guest projection.
@compute @workgroup_size(256)
fn initMotion(@builtin(global_invocation_id) id:vec3u) {
  let j=id.x;if(j>=gp.count||!isSnow(flag[j])){return;}
  affine[j].z=0.;if(grainOutsideRegion(pos[j].xy)){return;}
  affine[j].z=f32(snowCellOf[j]+1u);

}
@compute @workgroup_size(256)
fn trackMotion(@builtin(global_invocation_id) id:vec3u) {
  let i=id.x;if(i>=gp.count||!isSnow(flag[i])){return;}
  let tag=u32(affine[i].z);if(tag==0u||tag>gp.cells){return;}
  let index=tag-1u;let c=vec2i(i32(index%gp.width),i32(index/gp.width));
  let origin=vec2f(f32(bitcast<i32>(gp.ox)),f32(bitcast<i32>(gp.oy)));
  var low=(vec2f(c)+origin)*${LIQUID_CELL_DEFAULT};var high=low+vec2f(${LIQUID_CELL_DEFAULT});
  if(c.x==0){low.x=-1e20;}if(c.y==0){low.y=-1e20;}
  if(c.x==i32(gp.width)-1){high.x=1e20;}if(c.y==i32(gp.height)-1){high.y=1e20;}
  let delta=max(max(low-pos[i].xy,pos[i].xy-high),vec2f(0.));
  // Zero cannot raise this nonnegative bound. Quiet pile cells otherwise
  // make thousands of grains contend on the same unchanged atomic value.
  if(all(delta==vec2f(0.))){return;}
  atomicMax(&snowCellMotion[tag-1u],bitcast<u32>(length(delta)));
}
fn contactParticle(i:u32, shield:bool, sortedRank:u32) {
  if(i>=gp.count){return;}let fl=flag[i];if(!isSnow(fl)||(fl&32u)!=0u){return;}
  // Spatial passes read a snapshot gathered in sorted rank order, so each
  // cell's neighbors are contiguous. Scalar diagnostics keep particle order.
  let spatialRank=sortedRank!=0xffffffffu;
  let p=before[select(i,sortedRank,spatialRank)];if(grainOutsideRegion(p.xy)){return;}let diameter=airParams.wind.z;
  let spacing=diameter*(1.-select(0.,affine[i].y,airParams.rig.z>0.));
  let cell=vec2i(floor(p.xy*gp.inv))-vec2i(bitcast<i32>(gp.ox),bitcast<i32>(gp.oy));
  var correction=vec2f(0.);var impulse=vec2f(0.);var count=0.;var support=0.;var density=0.;
  var source=vec2f(0.,-1.);
  if(shield){
  let flow=flowAt(p.xy);
  var wind=airParams.wind.x;
  if(airParams.rig.z>0.){wind*=smoothstep(-12.,8.,airParams.rig.z-p.y);}
  else{wind+=12.*sin(airParams.wind.y*.43+p.y*.006);}
  source=-vec2f(wind+flow.x,flow.y-flow.z);
  if(gameP.player.x>.5&&gameP.rocket.x>.5&&gameP.rocket.y>.01){
    source=gameP.player.yz+vec2f(PLAYER_W*.5,PLAYER_H)-p.xy;
  }
  if(length(source)<.0001){source=vec2f(0.,-1.);}else{source=normalize(source);}
  }
  let reach=diameter*2.5;var occlusion=0.;
  for(var y=-2;y<=2;y++){for(var x=-2;x<=2;x++){
    let c=cell+vec2i(x,y);if(any(c<vec2i(0))||c.x>=i32(gp.width)||c.y>=i32(gp.height)){continue;}
    let index=u32(c.y)*gp.width+u32(c.x);let start=cellStart[index];let n=cellCount[index];
    if(n==0u){continue;}
    let origin=vec2f(f32(bitcast<i32>(gp.ox)),f32(bitcast<i32>(gp.oy)));
    var low=(vec2f(c)+origin)*${LIQUID_CELL_DEFAULT};var high=low+vec2f(${LIQUID_CELL_DEFAULT});
    if(c.x==0){low.x=-1e20;}if(c.y==0){low.y=-1e20;}
    if(c.x==i32(gp.width)-1){high.x=1e20;}if(c.y==i32(gp.height)-1){high.y=1e20;}
    let separation=max(max(low-p.xy,p.xy-high),vec2f(0.));
    let radius=select(diameter,max(2.5,reach),shield)+bitcast<f32>(atomicLoad(&snowCellMotion[index]))+.01;
    if(dot(separation,separation)>radius*radius){continue;}
    // Production supplies the exact sorted rank, excluding self before
    // dividing the complete bucket into weighted integer strata. Sparse
    // buckets keep every pair. Dense buckets have a fixed cost per grain,
    // while every physical record and the represented bucket mass remain.
    // Direct scalar entry points retain the exact diagnostic traversal.
    let own=sortedRank>=start&&sortedRank-start<n;
    let other=n-select(0u,1u,own);if(other==0u){continue;}
    let packed=other>16u&&sortedRank!=0xffffffffu;
    let samples=select(other,8u,packed);
    var phase=0.;
    if(other>samples){var h=i*747796405u+index*2891336453u;
      h=(h^(h>>16u))*2246822519u;phase=f32(h&65535u)/65536.;}
    for(var k=0u;k<samples;k++){
      var lo=k;var hi=k+1u;
      if(samples!=other){lo=k*other/samples;hi=(k+1u)*other/samples;}
      let population=f32(hi-lo);let repeats=select(1u,2u,packed);
      for(var representative=0u;representative<repeats;representative++){
      let weight=population/f32(repeats);
      let offset=select(phase,1.-phase,representative==1u);
      var slot=lo+min(u32(offset*population),hi-lo-1u);
      if(own&&slot>=sortedRank-start){slot+=1u;}
      // Spatial ranks come from the snow-only index, with own rank omitted.
      // The scalar diagnostic path still accepts mixed indices and filters them.
      var j=0u;
      if(!spatialRank){j=sortedIdx[start+slot];if(j==i||!isSnow(flag[j])){continue;}}
      let q=before[select(j,start+slot,spatialRank)];let delta=p.xy-q.xy;let d2=dot(delta,delta);
      if(!shield&&d2>=spacing*spacing){continue;}
      if(shield&&d2<6.25){density+=(1.-sqrt(d2)/2.5)*weight;}
      let along=dot(-delta,source);let across=abs(delta.x*source.y-delta.y*source.x);
      if(shield&&along>0.&&across<diameter*.7&&d2<reach*reach){
        occlusion+=(1.-across/(diameter*.7))*(1.-sqrt(d2)/reach)*weight;
      }
      if(d2>=spacing*spacing){continue;}
      var normal=vec2f(0.);var distance=0.;
      if(d2>1e-10){distance=sqrt(d2);normal=delta/distance;}
      else{
        if(spatialRank){j=sortedIdx[start+slot];}
        var h=min(i,j)*747796405u+max(i,j)*2891336453u;h=(h^(h>>16u))*2246822519u;
        let angle=f32(h&65535u)*.000095875262;normal=vec2f(cos(angle),sin(angle))*select(-1.,1.,i<j);
      }
      correction+=normal*(spacing-distance)*.5*weight;count+=weight;
      let relative=p.zw-q.zw;let closing=min(0.,dot(relative,normal));let normalImpulse=-closing*.5;
      let tangent=relative-normal*dot(relative,normal);let tangentSpeed=length(tangent);
      impulse+=(normal*normalImpulse-tangent*min(.5,.35*normalImpulse/max(tangentSpeed,.00001)))*weight;
      if(normal.y<-.35){support=max(support,-normal.y);}
      }
    }
  }}
  let scale=1./max(1.,count*.5);
  let shift=correction*scale;
  var velocity=p.zw+impulse*scale;
  let constraint=shift/airParams.rect.w;let constraint2=dot(constraint,constraint);
  let inward=dot(velocity,constraint);
  // Reconcile blocked motion with velocity, without creating outward energy.
  // Leaving gravity in velocity while projecting only position crushed piles.
  if(inward<0.&&constraint2>1e-12){velocity+=constraint*min(1.,-inward/constraint2);}
  pos[i]=vec4f(p.xy+shift,velocity);
  aux[i]=vec4f(select(aux[i].x,1.+density,shield),max(aux[i].y,support),p.xy);
  if(shield){affine[i].x=exp(-occlusion);}
}
@compute @workgroup_size(256)
fn contacts(@builtin(global_invocation_id) id:vec3u){contactParticle(id.x,false,0xffffffffu);}
@compute @workgroup_size(256)
fn shield(@builtin(global_invocation_id) id:vec3u){contactParticle(id.x,true,0xffffffffu);}
@compute @workgroup_size(256)
fn contactsSpatial(@builtin(global_invocation_id) id:vec3u){
  if(id.x>=snowSpatial.w){return;}contactParticle(sortedIdx[id.x],false,id.x);
}
@compute @workgroup_size(256)
fn shieldSpatial(@builtin(global_invocation_id) id:vec3u){
  if(id.x>=snowSpatial.w){return;}contactParticle(sortedIdx[id.x],true,id.x);
}
`;
  // Correct the nozzle field against the current resident snow surface.
  // The CPU mirror never defines this boundary; falling grains sample the
  // same projected air as grains in contact, including above a deep pile.
  var WGSL_SNOW_BOUNDARY = /* wgsl */ `
struct AirParams { rect:vec4f, domain:vec4f, wind:vec4f, rig:vec4f };
@group(0) @binding(0) var<uniform> ap:AirParams;
@group(0) @binding(1) var<storage,read> pos:array<vec4f>;
@group(0) @binding(2) var<storage,read> flags:array<u32>;
@group(0) @binding(3) var<storage,read_write> mass:array<atomic<u32>>;
@group(0) @binding(4) var<storage,read_write> field:array<vec4f>;
@group(0) @binding(5) var<storage,read> pressureIn:array<f32>;
@group(0) @binding(6) var<storage,read_write> pressureOut:array<f32>;
@group(0) @binding(7) var inlet:texture_2d<f32>;
@group(0) @binding(8) var outlet:texture_storage_2d<rgba32float,write>;
fn index(c:vec2i)->u32 { return u32(c.y*64+c.x); }
fn occupied(c:vec2i)->f32 {
  if(any(c<vec2i(0))||any(c>=vec2i(64))){return 0.;}
  if(textureLoad(inlet,c,0).z<.5){return 1.;}
  let packing=f32(atomicLoad(&mass[index(c)]))/4096.*ap.wind.z*ap.wind.z*.8660254/(ap.rect.z*ap.rect.z);
  return smoothstep(.15,.6,packing);
}
fn openFace(c:vec2i,axis:vec2i)->f32 { return (1.-occupied(c))*(1.-occupied(c-axis)); }
fn baseFace(c:vec2i)->vec2f {
  let uv=textureLoad(inlet,clamp(c,vec2i(0),vec2i(63)),0).xy;
  let left=textureLoad(inlet,clamp(c-vec2i(1,0),vec2i(0),vec2i(63)),0).x;
  let above=textureLoad(inlet,clamp(c-vec2i(0,1),vec2i(0),vec2i(63)),0).y;
  return vec2f((uv.x+left)*.5*openFace(c,vec2i(1,0)),(uv.y+above)*.5*openFace(c,vec2i(0,1)));
}
@compute @workgroup_size(256)
fn clear(@builtin(global_invocation_id) id:vec3u){
  if(id.x>=4096u){return;}atomicStore(&mass[id.x],0u);pressureOut[id.x]=0.;
}
@compute @workgroup_size(256)
fn splat(@builtin(global_invocation_id) id:vec3u){
  let i=id.x;if(i>=u32(ap.domain.z)){return;}
  let fl=flags[i];if(((fl&3u)|((fl>>4u)&4u))!=5u||(fl&32u)!=0u){return;}
  let p=(pos[i].xy-ap.rect.xy)/ap.rect.z-vec2f(.5);let cell=vec2i(floor(p));let f=fract(p);
  for(var y=0;y<2;y++){for(var x=0;x<2;x++){
    let c=cell+vec2i(x,y);if(any(c<vec2i(0))||any(c>=vec2i(64))){continue;}
    let weight=select(1.-f.x,f.x,x==1)*select(1.-f.y,f.y,y==1);
    atomicAdd(&mass[index(c)],u32(round(weight*4096.)));
  }}
}
@compute @workgroup_size(256)
fn prepare(@builtin(global_invocation_id) id:vec3u){
  let i=id.x;if(i>=4096u){return;}let c=vec2i(i32(i%64u),i32(i/64u));
  let uv=baseFace(c);let div=baseFace(c+vec2i(1,0)).x-uv.x+baseFace(c+vec2i(0,1)).y-uv.y;
  field[i]=vec4f(uv,div,occupied(c));pressureOut[i]=0.;
}
@compute @workgroup_size(256)
fn pressure(@builtin(global_invocation_id) id:vec3u){
  let i=id.x;if(i>=4096u){return;}let c=vec2i(i32(i%64u),i32(i/64u));
  if(any(c<=vec2i(0))||any(c>=vec2i(63))){pressureOut[i]=0.;return;}
  let empty=1.-field[i].w;
  let weights=empty*(vec4f(1.)-vec4f(field[i-1u].w,field[i+1u].w,field[i-64u].w,field[i+64u].w));
  let sum=dot(weights,vec4f(1.));
  let neighbors=vec4f(pressureIn[i-1u],pressureIn[i+1u],pressureIn[i-64u],pressureIn[i+64u]);
  pressureOut[i]=select(0.,(dot(weights,neighbors)-field[i].z)/max(sum,.000001),sum>.000001);
}
fn face(c:vec2i)->vec2f {
  let i=index(c);let p=pressureIn[i];let empty=1.-field[i].w;
  return field[i].xy-empty*vec2f((1.-field[i-1u].w)*(p-pressureIn[i-1u]),
    (1.-field[i-64u].w)*(p-pressureIn[i-64u]));
}
@compute @workgroup_size(256)
fn finish(@builtin(global_invocation_id) id:vec3u){
  let i=id.x;if(i>=4096u){return;}let c=vec2i(i32(i%64u),i32(i/64u));
  if(any(c<=vec2i(0))||any(c>=vec2i(63))){textureStore(outlet,c,vec4f(0.));return;}
  var edge=clamp(f32(min(min(c.x,c.y),min(63-c.x,63-c.y)))/4.,0.,1.);edge=edge*edge*(3.-2.*edge);
  let world=ap.rect.xy+(vec2f(c)+vec2f(.5))*ap.rect.z;
  let distance=world-ap.rig.xy;
  let r=vec2f(distance.x/348.,distance.y/select(576.,120.,distance.y<0.));
  let radius=sqrt(sqrt(dot(r*r,r*r)));
  var fade=clamp((1.-radius)/.3,0.,1.);fade=fade*fade*(3.-2.*fade);edge*=fade;
  let uv=face(c);let empty=1.-field[i].w;
  // Face values are volume flux. Drag samples the velocity in the open
  // fraction, otherwise a half-filled surface damps its air a second time.
  let velocity=vec2f((uv.x+face(c+vec2i(1,0)).x)*.5,(uv.y+face(c+vec2i(0,1)).y)*.5)/max(.1,empty)*edge;
  var surface=0.;for(var below=1;below<=3&&c.y+below<64;below++){
    surface=max(surface,field[i+u32(below)*64u].w*f32(4-below)/3.);
  }
  let time=ap.wind.w;
  let gust=.72+.28*sin(world.x*.17+world.y*.11+time*9.7)*sin(world.x*.071-world.y*.13-time*6.3);
  let impact=max(0.,textureLoad(inlet,c,0).y-velocity.y);
  let lift=min(460.,max(max(0.,abs(velocity.x)-12.)*4.8,impact*2.))*surface*gust*edge;
  textureStore(outlet,c,vec4f(velocity,empty,lift));
}
`;
  // One cooperative workgroup performs every Jacobi iteration, preserving both
  // ping-pong buffers. Cached coefficients depend only on the fixed field.
  function snowPressureFusedShader(lanes) {
    var cellsPerLane=4096/lanes;
    return /* wgsl */ `
@group(0) @binding(4) var<storage,read> field:array<vec4f>;
@group(0) @binding(5) var<storage,read_write> pressureA:array<f32>;
@group(0) @binding(6) var<storage,read_write> pressureB:array<f32>;
var<workgroup> jacobiA:array<f32,4096>;
var<workgroup> jacobiB:array<f32,4096>;

@compute @workgroup_size(${lanes})
fn pressureFused(@builtin(local_invocation_id) lid:vec3u) {
  var coefficients:array<vec4f,${cellsPerLane}>;
  var sums:array<f32,${cellsPerLane}>;
  var divergences:array<f32,${cellsPerLane}>;
  var interior:array<bool,${cellsPerLane}>;
  for(var tile=0u;tile<${cellsPerLane}u;tile++) {
    let i=lid.x+tile*${lanes}u;
    jacobiA[i]=pressureA[i];jacobiB[i]=pressureB[i];
    let c=vec2i(i32(i%64u),i32(i/64u));
    interior[tile]=all(c>vec2i(0))&&all(c<vec2i(63));
    if(interior[tile]) {
      let empty=1.-field[i].w;
      let weights=empty*(vec4f(1.)-vec4f(field[i-1u].w,field[i+1u].w,field[i-64u].w,field[i+64u].w));
      coefficients[tile]=weights;
      sums[tile]=dot(weights,vec4f(1.));
      divergences[tile]=field[i].z;
    }
  }
  workgroupBarrier();
  for(var iteration=0u;iteration<60u;iteration++) {
    for(var tile=0u;tile<${cellsPerLane}u;tile++) {
      let i=lid.x+tile*${lanes}u;
      var value=0.;
      if(interior[tile]) {
        var neighbors:vec4f;
        if((iteration&1u)==0u) {
          neighbors=vec4f(jacobiA[i-1u],jacobiA[i+1u],jacobiA[i-64u],jacobiA[i+64u]);
        } else {
          neighbors=vec4f(jacobiB[i-1u],jacobiB[i+1u],jacobiB[i-64u],jacobiB[i+64u]);
        }
        value=select(0.,(dot(coefficients[tile],neighbors)-divergences[tile])/max(sums[tile],.000001),sums[tile]>.000001);
      }
      if((iteration&1u)==0u) {jacobiB[i]=value;} else {jacobiA[i]=value;}
    }
    workgroupBarrier();
  }
  for(var tile=0u;tile<${cellsPerLane}u;tile++) {
    let i=lid.x+tile*${lanes}u;
    pressureA[i]=jacobiA[i];pressureB[i]=jacobiB[i];
  }
}
`;
  }

  function buildSnowBoundary(instance) {
    var dev=instance.device;
    instance.snowProjectedAir=dev.createTexture({label:'snow.surfaceAir',size:[64,64],format:'rgba32float',
      usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.STORAGE_BINDING|GPUTextureUsage.COPY_SRC});
    ['snowAirMass','snowAirPressure0','snowAirPressure1'].forEach(function(name){
      instance.buf[name]=dev.createBuffer({label:name,size:4096*4,usage:GPUBufferUsage.STORAGE});
    });
    instance.buf.snowAirField=dev.createBuffer({label:'snow.airFaces',size:4096*16,usage:GPUBufferUsage.STORAGE});
    var entries=[{binding:0,visibility:GPUShaderStage.COMPUTE,buffer:{type:'uniform'}}];
    for(var b=1;b<=6;b++)entries.push({binding:b,visibility:GPUShaderStage.COMPUTE,
      buffer:{type:[1,2,5].indexOf(b)>=0?'read-only-storage':'storage'}});
    entries.push({binding:7,visibility:GPUShaderStage.COMPUTE,texture:{sampleType:'unfilterable-float'}},
      {binding:8,visibility:GPUShaderStage.COMPUTE,storageTexture:{access:'write-only',format:'rgba32float'}});
    var bgl=dev.createBindGroupLayout({entries:entries}),layout=dev.createPipelineLayout({bindGroupLayouts:[bgl]});
    var module=dev.createShaderModule({code:WGSL_SNOW_BOUNDARY});instance.snowBoundaryPipes={};
    ['clear','splat','prepare','pressure','finish'].forEach(function(name){
      queuePipeline(instance, instance.snowBoundaryPipes, name, {label:'snow.air.'+name,layout:layout,compute:{module:module,entryPoint:name}});
    });
    instance.snowBoundaryBG=[0,1].map(function(ping){
      var buffers=[instance.snowGrainParams,instance.buf.pos,instance.buf.flag,instance.buf.snowAirMass,
        instance.buf.snowAirField,instance.buf['snowAirPressure'+ping],instance.buf['snowAirPressure'+(1-ping)]];
      var binds=buffers.map(function(buffer,binding){return {binding:binding,resource:{buffer:buffer}};});
      binds.push({binding:7,resource:instance.snowAirTexture.createView()},{binding:8,resource:instance.snowProjectedAir.createView()});
      return dev.createBindGroup({layout:bgl,entries:binds});
    });
  }
  // Publish this optional pipeline only after asynchronous validation succeeds.
  // The ordinary 60-dispatch solve remains available during compilation and on
  // devices with less than 32 KiB of workgroup storage.
  function buildSnowBoundaryFused(instance) {
    var dev=instance.device, token={};
    instance.snowBoundaryFusedRequest=token;
    instance.snowBoundaryFused=null;
    instance.snowBoundaryFusedError=null;
    instance.snowBoundaryFusedReady=Promise.resolve(false);
    if(!(dev.limits.maxComputeWorkgroupStorageSize>=32768))return;
    var limit=Math.min(dev.limits.maxComputeInvocationsPerWorkgroup||256,
      dev.limits.maxComputeWorkgroupSizeX||256);
    var lanes=limit>=1024?1024:limit>=512?512:256;
    var scopeOpen=false;
    function failed(error){
      if(instance.snowBoundaryFusedRequest===token)
        instance.snowBoundaryFusedError=String(error&&error.message||error).slice(0,240);
      return false;
    }
    try {
      dev.pushErrorScope('validation');scopeOpen=true;
      var bgl=dev.createBindGroupLayout({entries:[
        {binding:4,visibility:GPUShaderStage.COMPUTE,buffer:{type:'read-only-storage'}},
        {binding:5,visibility:GPUShaderStage.COMPUTE,buffer:{type:'storage'}},
        {binding:6,visibility:GPUShaderStage.COMPUTE,buffer:{type:'storage'}}]});
      var descriptor={label:'snow.air.pressureFused',
        layout:dev.createPipelineLayout({bindGroupLayouts:[bgl]}),
        compute:{module:dev.createShaderModule({code:snowPressureFusedShader(lanes)}),entryPoint:'pressureFused'}};
      var pipeline=dev.createComputePipelineAsync
        ?dev.createComputePipelineAsync(descriptor):Promise.resolve(dev.createComputePipeline(descriptor));
      var group=dev.createBindGroup({layout:bgl,entries:[
        {binding:4,resource:{buffer:instance.buf.snowAirField}},
        {binding:5,resource:{buffer:instance.buf.snowAirPressure0}},
        {binding:6,resource:{buffer:instance.buf.snowAirPressure1}}]});
      // Pop synchronously: unrelated frame work must not enter this scope while
      // pipeline compilation is pending.
      var validation=dev.popErrorScope();scopeOpen=false;
      instance.snowBoundaryFusedReady=Promise.all([pipeline,validation]).then(function(results){
        if(results[1])return failed(results[1]);
        if(instance.snowBoundaryFusedRequest!==token || instance.device!==dev)return false;
        instance.snowBoundaryFused={pipeline:results[0],group:group,lanes:lanes};
        return true;
      }).catch(failed);
    } catch(error) {
      if(pipeline&&pipeline.catch)pipeline.catch(function(){});
      if(scopeOpen)dev.popErrorScope().catch(function(){});
      failed(error);
    }
  }

  function runSnowBoundary(instance) {
    if(!instance.snowGrainHost[7])return;
    var pass=instance.frameEncoder.beginComputePass({label:'snow.surfaceAir'});
    function dispatch(name,ping,count){
      pass.setPipeline(instance.snowBoundaryPipes[name]);pass.setBindGroup(0,instance.snowBoundaryBG[ping]);
      pass.dispatchWorkgroups(Math.ceil(count/256));
    }
    dispatch('clear',0,4096);dispatch('splat',0,instance.uploadedCount);dispatch('prepare',1,4096);
    if(instance.snowBoundaryFused){
      pass.setPipeline(instance.snowBoundaryFused.pipeline);
      pass.setBindGroup(0,instance.snowBoundaryFused.group);pass.dispatchWorkgroups(1);
    }else for(var iteration=0;iteration<60;iteration++)dispatch('pressure',iteration%2,4096);
    dispatch('finish',0,4096);pass.end();
  }

  // Contact snapshot in snow-index rank order (one gathered copy per pass).
  var WGSL_SNOW_GATHER = /* wgsl */ `
@group(0) @binding(0) var<uniform> snowSpatial:vec4u;
@group(0) @binding(1) var<storage,read> pos:array<vec4f>;
@group(0) @binding(2) var<storage,read> sortedIdx:array<u32>;
@group(0) @binding(3) var<storage,read_write> sortedBefore:array<vec4f>;
@compute @workgroup_size(256)
fn gather(@builtin(global_invocation_id) id:vec3u){
  if(id.x>=snowSpatial.w){return;}sortedBefore[id.x]=pos[sortedIdx[id.x]];
}
`;
  function buildSnowGrainPipeline(instance) {
    if (instance.snowGrainPipe) return;
    var dev=instance.device;
    instance.buf.snowBefore=dev.createBuffer({label:'snow.contactSnapshot',size:instance.maxParticles*16,
      usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST});
    instance.buf.snowWater=dev.createBuffer({label:'snow.water',size:GRID_MAX_CELLS*2,
      usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST});
    instance.snowGrainParams=dev.createBuffer({label:'snow.params',size:128,usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST});
    instance.snowGrainHost=new Float32Array(32);
    instance.snowAirTexture=dev.createTexture({label:'snow.air',size:[64,64],format:'rgba32float',usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});
    buildSnowBoundary(instance);
    buildSnowBoundaryFused(instance);
    var entries=[{binding:0,visibility:GPUShaderStage.COMPUTE,buffer:{type:'uniform'}},
      {binding:1,visibility:GPUShaderStage.COMPUTE,buffer:{type:'uniform'}}];
    for(var b=2;b<=9;b++)entries.push({binding:b,visibility:GPUShaderStage.COMPUTE,buffer:{type:[3,7,8,9].indexOf(b)>=0?'read-only-storage':'storage'}});
    entries.push({binding:10,visibility:GPUShaderStage.COMPUTE,texture:{sampleType:'unfilterable-float'}},
      {binding:11,visibility:GPUShaderStage.COMPUTE,buffer:{type:'uniform'}},
      {binding:12,visibility:GPUShaderStage.COMPUTE,buffer:{type:'uniform'}},
      {binding:13,visibility:GPUShaderStage.COMPUTE,buffer:{type:'storage'}},
      {binding:21,visibility:GPUShaderStage.COMPUTE,buffer:{type:'storage'}});
    var bgl=dev.createBindGroupLayout({entries:entries}),layout=dev.createPipelineLayout({bindGroupLayouts:[bgl]});
    var module=dev.createShaderModule({code:WGSL_SNOW_GRAINS});
    instance.snowGrainPipe={};
    ['waterSurface','predict','trackMotion','contacts','shield','contactsSpatial','shieldSpatial'].forEach(function(name){queuePipeline(instance, instance.snowGrainPipe, name, {label:'snow.'+name,layout:layout,compute:{module:module,entryPoint:name}});});
    var buffers=[instance.paramsBuf,instance.snowGrainParams,instance.buf.pos,instance.buf.snowBefore,
      instance.buf.aux,instance.buf.flag,instance.buf.affine,instance.buf.cellCount,instance.buf.cellStart,instance.buf.sortedIdx];
    var binds=buffers.map(function(buffer,index){return {binding:index,resource:{buffer:buffer}};});
    binds.push({binding:10,resource:instance.snowProjectedAir.createView()},
      {binding:11,resource:{buffer:instance.gameParamsBufs[0]}},
      {binding:12,resource:{buffer:instance.buf.snowGrainDispatch}},
      {binding:13,resource:{buffer:instance.buf.cellCursor}},
      {binding:21,resource:{buffer:instance.buf.snowWater}});
    // The unfused predictor also needs the current water substep's wave,
    // rather than repeating slot zero across a long frame.
    instance.snowPredictBG=instance.gameParamsBufs.map(function(game) {
      return dev.createBindGroup({layout:bgl,entries:binds.map(function(entry) {
        return entry.binding===11 ? {binding:11,resource:{buffer:game}} : entry;
      })});
    });
    instance.snowGrainBG=instance.snowPredictBG[0];
    var gatherBGL=dev.createBindGroupLayout({entries:[
      {binding:0,visibility:GPUShaderStage.COMPUTE,buffer:{type:'uniform'}},
      {binding:1,visibility:GPUShaderStage.COMPUTE,buffer:{type:'read-only-storage'}},
      {binding:2,visibility:GPUShaderStage.COMPUTE,buffer:{type:'read-only-storage'}},
      {binding:3,visibility:GPUShaderStage.COMPUTE,buffer:{type:'storage'}}]});
    queuePipeline(instance, instance, 'snowGatherPipe', {label:'snow.gatherSnapshot',layout:dev.createPipelineLayout({bindGroupLayouts:[gatherBGL]}),
      compute:{module:dev.createShaderModule({code:WGSL_SNOW_GATHER}),entryPoint:'gather'}});
    instance.snowGatherBG=dev.createBindGroup({layout:gatherBGL,entries:[
      {binding:0,resource:{buffer:instance.buf.snowGrainDispatch}},{binding:1,resource:{buffer:instance.buf.pos}},
      {binding:2,resource:{buffer:instance.buf.sortedIdx}},{binding:3,resource:{buffer:instance.buf.snowBefore}}]});
    var initEntries=entries.filter(function(e){return [0,2,5,6].indexOf(e.binding)>=0;});
    initEntries.push({binding:14,visibility:GPUShaderStage.COMPUTE,buffer:{type:'read-only-storage'}});
    var initBGL=dev.createBindGroupLayout({entries:initEntries});
    queuePipeline(instance, instance.snowGrainPipe, 'initMotion', {label:'snow.initMotion',layout:dev.createPipelineLayout({bindGroupLayouts:[initBGL]}),compute:{module:module,entryPoint:'initMotion'}});
    var initBinds=binds.filter(function(e){return [0,2,5,6].indexOf(e.binding)>=0;});
    initBinds.push({binding:14,resource:{buffer:instance.buf.cellOf}});
    instance.snowInitMotionBG=dev.createBindGroup({layout:initBGL,entries:initBinds});
    buildSnowTick(instance);
  }
  function prepareSnowGrains(instance,dt,reuse,wet) {
    buildSnowGrainPipeline(instance);
    var a=instance.liquid&&instance.liquid.getSnowAir?instance.liquid.getSnowAir():null;
    var h=instance.snowGrainHost;
    // A thrifty host does not solve the air every frame. Between solves the
    // last field stays where it was worked out.
    var held=instance.snowAirHeld=!!(reuse&&a&&a.active&&h[7]);
    if(!held){h[0]=a?a.x:0;h[1]=a?a.y:0;}
    h[2]=a?a.cell:12;h[3]=dt;
    h[4]=64;h[5]=64;h[6]=instance.uploadedCount;h[7]=a&&a.active?1:0;
    h[8]=a&&a.wind||0;h[9]=a&&a.clock||0;h[10]=instance.cellSize/Math.sqrt(LIQUID_SNOW_DENSITY);h[11]=a&&a.time||0;h[12]=a&&a.rigX||0;h[13]=a&&a.rigY||0;h[14]=a&&a.surfaceY||0;h[15]=a&&a.travel||0;
    if(a&&a.active&&!held)instance.queue.writeTexture({texture:instance.snowAirTexture},a.grainField||a.field,{bytesPerRow:a.w*16},[a.w,a.h]);
    var g=instance.grid;
    h[16]=g.originX*instance.cellSize;h[17]=g.originY*instance.cellSize;
    h[18]=wet?g.w/2:0;h[19]=wet?g.h/2:0;
    if(a&&a.tread)h.set(a.tread,20);else h.fill(0,20,24);
    if(a&&a.pressurePatch)h.set(a.pressurePatch,24);else h.fill(0,24,28);
    h[28]=a&&a.shaftX||0;
    instance.queue.writeBuffer(instance.snowGrainParams,0,h);
  }
  function runSnowGrains(instance,kind,substepSlot,initMotion,terrainOnly) {
    var enc=instance.frameEncoder;
    var spatialSnapshot=instance.snowGridOnly&&(kind==='contacts'||kind==='shield');
    if(kind!=='predict'&&!spatialSnapshot)enc.copyBufferToBuffer(instance.buf.pos,0,instance.buf.snowBefore,0,instance.uploadedCount*16);
    instance.snowTrackContactMotion=kind!=='predict';
    if(initMotion)enc.clearBuffer(instance.buf.cellCursor,0,instance.grid.cells*4);
    var pass=enc.beginComputePass({label:'snow.'+kind});
    // The snow count cannot exceed uploadedCount. These spatial kernels return
    // before accessing any particle beyond that count, so the direct upper bound
    // avoids indirect-argument validation without changing active invocations.
    if(spatialSnapshot){pass.setPipeline(instance.snowGatherPipe);pass.setBindGroup(0,instance.snowGatherBG);
      pass.dispatchWorkgroups(Math.ceil(instance.uploadedCount/256));}
    pass.setBindGroup(0,kind==='predict' ? instance.snowPredictBG[substepSlot || 0] : instance.snowGrainBG);
    if(initMotion){pass.setPipeline(instance.snowGrainPipe.initMotion);pass.setBindGroup(0,instance.snowInitMotionBG);pass.dispatchWorkgroups(Math.ceil(instance.uploadedCount/256));pass.setBindGroup(0,instance.snowGrainBG);pass.setPipeline(instance.snowGrainPipe.trackMotion);pass.dispatchWorkgroups(Math.ceil(instance.uploadedCount/256));}
    var spatial = instance.snowGridOnly && (kind === 'contacts' || kind === 'shield');
    pass.setPipeline(instance.snowGrainPipe[spatial ? kind+'Spatial' : kind]);
    pass.dispatchWorkgroups(Math.ceil(instance.uploadedCount/256));
    if (substepSlot === undefined) pass.end();
    else runCollide(instance, substepSlot, true, pass, terrainOnly);
  }

  /* ---- Fused snow tick (v29.11.0) ------------------------------------
   * One grain tick is: predict, resolve terrain, index, contact, resolve
   * terrain, contact (or shield), resolve terrain and resident skins. The
   * separate kernels above take 23 dispatches and two buffer copies per tick,
   * and each dispatch waits for the one before it. Every step except the
   * index and the contacts touches only its own grain, so those steps join
   * the dispatch before them here. Seven dispatches remain:
   *
   *   predict   force, terrain, then count the grain into its cell
   *   allocate  first grain in each cell reserves the cell's slots
   *   scatter   index and position snapshot in slot order
   *   contact   first contact, terrain, how far each cell's grains strayed
   *   settle    second contact or shield, terrain; marks grains near a skin
   *   guests    resident skins, queueing grains whose nearest face is blocked
   *   escape    one workgroup per queued grain; also empties the index
   *
   * The physics per grain is the text or arithmetic of the kernels above. An
   * atomic slot allocator replaces the block bitmap and three prefix-scan
   * passes: contacts only need each cell's grains to be contiguous. The index
   * has its own buffers, zero between ticks, so the water grid is untouched.
   * The separate kernels stay as the fallback while these compile, and for
   * curved boundaries, mixed materials and native toy extensions. */
  var WGSL_SNOW_TICK_BINDINGS = {
    fallbackCount: '@group(0) @binding(7) var<storage, read_write> snowFallbackCount : array<atomic<u32>>;\n',
    fallbackIndices: '@group(0) @binding(8) var<storage, read_write> snowFallbackIndices : array<u32>;\n',
    primary: '@group(0) @binding(9) var<storage, read_write> snowPrimaryCache : array<SnowPrimaryCache>;\n',
    affine: '@group(0) @binding(10) var<storage, read_write> affine : array<vec4f>;\n',
    air: '@group(0) @binding(11) var<uniform> airParams : GrainParams;\n@group(0) @binding(12) var air : texture_2d<f32>;\n',
    airParams: '@group(0) @binding(11) var<uniform> airParams : GrainParams;\n',
    cellsAtomic: '@group(0) @binding(13) var<storage, read_write> snowCells : array<atomic<u32>>;\n',
    cells: '@group(0) @binding(13) var<storage, read_write> snowCells : array<vec2u>;\n',
    motionAtomic: '@group(0) @binding(14) var<storage, read_write> snowMotion : array<atomic<u32>>;\n',
    motion: '@group(0) @binding(14) var<storage, read_write> snowMotion : array<u32>;\n',
    cellOf: '@group(0) @binding(15) var<storage, read_write> cellOf : array<u32>;\n',
    sorted: '@group(0) @binding(16) var<storage, read_write> sortedIdx : array<u32>;\n',
    first: '@group(0) @binding(17) var<storage, read_write> snapshotA : array<vec4f>;\n',
    second: '@group(0) @binding(18) var<storage, read_write> snapshotB : array<vec4f>;\n',
    tally: '@group(0) @binding(19) var<storage, read_write> snowTally : array<atomic<u32>>;\n',
    water: WGSL_SNOW_WATER,
    grains: '@group(0) @binding(20) var<uniform> snowIndexed : vec4u;\n'
  };
  var WGSL_SNOW_TICK_COMMON = /* wgsl */ `
struct GrainParams { rect:vec4f, domain:vec4f, wind:vec4f, rig:vec4f, water:vec4f, tread:vec4f, shoe:vec4f, shaftX:f32 };
const NO_CELL : u32 = 0xffffffffu;
const NEAR_SKIN : f32 = -1.0;
const GRAIN_RADIUS : f32 = 2.5 / sqrt(3.2) * 0.5;
fn isSnow(fl:u32)->bool { return ((fl&3u)|((fl>>4u)&4u))==5u; }
fn gridOrigin()->vec2i { return vec2i(bitcast<i32>(gp.originX),bitcast<i32>(gp.originY)); }
fn flatCell(p:vec2f)->u32 {
  let c=clamp(vec2i(floor(p/CELL))-gridOrigin(),vec2i(0),vec2i(i32(gp.gridW),i32(gp.gridH))-vec2i(1));
  return u32(c.y)*gp.gridW+u32(c.x);
}
`;
  // The same axis sweep and bisection as the separate snow kernel. A sweep
  // spans far less than a tile, so the four tiles it can touch are read once
  // and all eight ring probes are tested together against those bits.
  var WGSL_SNOW_TICK_SWEEP = /* wgsl */ `
struct GrainTiles { first:vec2f, bits:u32, known:bool };
struct GrainMove { p:vec2f, velocity:vec2f, support:f32 };
fn tileSolid(tile:vec2i)->u32 {
  if(any(tile<vec2i(0))||tile.x>=i32(gp.tileW)||tile.y>=i32(gp.tileH)){return 0u;}
  let index=u32(tile.y)*gp.tileW+u32(tile.x);
  if(partialTile(index)){return 16u;}
  return (terrainMask[index>>5u]>>(index&31u))&1u;
}
fn grainTiles(a:vec2f,b:vec2f)->GrainTiles {
  if(any(a!=a)||any(b!=b)||any(abs(a)>vec2f(1e8))||any(abs(b)>vec2f(1e8))||gp.worldTile<=0.){return GrainTiles(vec2f(0.),0u,false);}
  let reach=vec2f(GRAIN_RADIUS+.01);
  let first=floor((min(a,b)-reach)/gp.worldTile);let last=floor((max(a,b)+reach)/gp.worldTile);
  if(any(last-first>vec2f(1.))){return GrainTiles(vec2f(0.),0u,false);}
  let tile=vec2i(first)-vec2i(bitcast<i32>(gp.tileOrigC),bitcast<i32>(gp.tileOrigR));
  let bits=tileSolid(tile)|(tileSolid(tile+vec2i(1,0))<<1u)|(tileSolid(tile+vec2i(0,1))<<2u)|(tileSolid(tile+vec2i(1,1))<<3u);
  return GrainTiles(first,bits,bits<16u);
}
fn grainRingSolid(tiles:GrainTiles,c:vec2f)->bool {
  let r=GRAIN_RADIUS;let d=r*0.70710678;
  let ax=c.x+vec4f(0.,0.,-r,r);let ay=c.y+vec4f(r,-r,0.,0.);
  let bx=c.x+vec4f(-d,d,-d,d);let by=c.y+vec4f(-d,-d,d,d);
  if(!tiles.known){
    for(var i=0u;i<4u;i++){if(terrainSolidAt(ax[i],ay[i])||terrainSolidAt(bx[i],by[i])){return true;}}
    return false;
  }
  let a=vec4u((floor(ay/gp.worldTile)-tiles.first.y)*2.+floor(ax/gp.worldTile)-tiles.first.x);
  let b=vec4u((floor(by/gp.worldTile)-tiles.first.y)*2.+floor(bx/gp.worldTile)-tiles.first.x);
  return any((((vec4u(tiles.bits)>>a)|(vec4u(tiles.bits)>>b))&vec4u(1u))!=vec4u(0u));
}
fn grainSweep(origin:vec2f,state:vec4f,resting:f32)->GrainMove {
  var p=origin;var velocity=state.zw;var support=resting;
  let tiles=grainTiles(origin,state.xy);
  for(var axis=0u;axis<2u;axis++){
    let start=p[axis];let delta=state[axis]-start;
    if(delta==0.){continue;}
    let steps=max(1u,u32(ceil(abs(delta)/max(0.25,GRAIN_RADIUS*0.5))));
    var clear=start;
    if(tiles.known&&tiles.bits==0u){
      // Keep the sampled endpoint's rounding; it can differ from state[axis].
      clear=start+delta/f32(steps);
      if(steps>1u){clear=start+delta*f32(steps)/f32(steps);}
    }else{
      var step=1u;var blocked=start;var candidate=start+delta/f32(steps);var refining=0u;
      loop {
        var test=p;test[axis]=candidate;
        if(grainRingSolid(tiles,test)){blocked=candidate;refining=max(refining,1u);}
        else{clear=candidate;}
        if(refining!=0u){
          if(refining>=9u){break;}
          refining+=1u;candidate=(clear+blocked)*0.5;
        }else{
          step+=1u;if(step>steps){break;}
          candidate=start+delta*f32(step)/f32(steps);
        }
      }
      if(refining!=0u){
        let normal=select(1.0,-1.0,delta>0.0);
        let inward=velocity[axis]*normal;
        if(inward<0.0){
          velocity[axis]=velocity[axis]-inward*normal;
          let tangent=1u-axis;
          velocity[tangent]=sign(velocity[tangent])*max(0.0,abs(velocity[tangent])+inward*0.35);
        }
        if(axis==1u&&normal<0.0){support=1.0;}
      }
    }
    p[axis]=clear;
  }
  // Reuse the normal-only moving-hull projection once, outside all sweeps.
  if (support > 0. && resting == 0.) { p.x += ledgeSlide(p, GRAIN_RADIUS, sp.local.w); }
  let projected=projectMiner(p,velocity,GRAIN_RADIUS,true);
  if(projected.y<p.y){support=1.0;}
  return GrainMove(projected.xy,projected.zw,support);
}
`;
  function snowTickReplace(source, from, to) {
    if (source.split(from).length !== 2) throw new Error('snow tick source differs: ' + from.slice(0, 60));
    return source.replace(from, function () { return to; });
  }
  // World limits, speed limit and bath bowl: the separate kernels' own text.
  function snowTickFinish() {
    return snowTickReplace(snowTickReplace(snowNoGuestState + snowNoGuestTail + WGSL_SNOW_FINALIZE,
      '  pos[i] = bowlProject(vec4<f32>(p, velocity),radius);', '  let settled = bowlProject(vec4<f32>(p, velocity),radius);\n  pos[i] = settled;'),
      'vec4<f32>(aux[i].x, support, p)', 'vec4<f32>(density, support, p)');
  }
  function snowTickRest() {
    return '\nfn grainRest(i:u32,fl:u32,moved:GrainMove,density:f32)->vec4f {\n' +
      '  let radius=GRAIN_RADIUS;let r=radius;var p=moved.p;var velocity=moved.velocity;var support=moved.support;\n' +
      '  var x=p.x;var y=p.y;var vx=velocity.x;var vy=velocity.y;\n' + snowTickFinish() + '  return settled;\n}\n';
  }
  // Force, wind and air helpers are taken from the separate grain kernels.
  function snowTickPart(from, to) {
    var a = WGSL_SNOW_GRAINS.indexOf(from), b = WGSL_SNOW_GRAINS.indexOf(to, a);
    if (a < 0 || b <= a) throw new Error('snow tick source differs: ' + from.slice(0, 60));
    return WGSL_SNOW_GRAINS.slice(a, b).replace(/gp\.tile\b/g, 'gp.worldTile').replace(/gp\.cols\b/g, 'gp.worldCols').replace(/gp\.rows\b/g, 'gp.worldRows');
  }
  function snowTickPredict() {
    var body = snowTickPart('  let p=pos[i];if(grainOutsideRegion(p.xy)){return;}var size', '  pos[i]=vec4f(next,velocity);aux[i]')
      .replace('if(grainOutsideRegion(p.xy)){return;}', '');
    return /* wgsl */ `
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) id:vec3u) {
  let i=id.x;if(i>=gp.count){return;}
  let fl=flag[i];if(!isSnow(fl)){cellOf[i]=NO_CELL;return;}
  var settledAt=pos[i].xy;
  if((fl&32u)==0u&&!outOfRegion(settledAt)){
` + body + /* wgsl */ `
    affine[i]=vec4f(exposure,strain,0.,size);
    if(outOfRegion(next)){
      pos[i]=vec4f(next,velocity);aux[i]=vec4f(aux[i].x,0.,p.xy);flag[i]=fl&~0x00ffff10u;settledAt=next;
    }else{settledAt=grainRest(i,fl,grainSweep(p.xy,vec4f(next,velocity),0.),aux[i].x).xy;}
  }
  if(outOfRegion(settledAt)){cellOf[i]=NO_CELL;affine[i].z=0.;return;}
  let cell=flatCell(settledAt);cellOf[i]=cell;
  affine[i].z=f32(atomicAdd(&snowCells[cell*2u],1u));
  atomicAdd(&snowTally[0],1u);
}
`;
  }
  var WGSL_SNOW_TICK_ALLOCATE = /* wgsl */ `
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) id:vec3u) {
  let i=id.x;if(i>=gp.count){return;}
  let cell=cellOf[i];if(cell==NO_CELL||affine[i].z!=0.){return;}
  atomicStore(&snowCells[cell*2u+1u],atomicAdd(&snowTally[1],atomicLoad(&snowCells[cell*2u])));
}
`;
  var WGSL_SNOW_TICK_SCATTER = /* wgsl */ `
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) id:vec3u) {
  let i=id.x;if(i==0u){atomicStore(&snowFallbackCount[0],0u);}
  if(i>=gp.count){return;}
  let cell=cellOf[i];if(cell==NO_CELL){return;}
  let slot=snowCells[cell].y+u32(affine[i].z);sortedIdx[slot]=i;snapshotA[slot]=pos[i];
}
`;
  // Pair response of contactParticle's spatial path: same cells, strata and
  // order of accumulation. A row's cells are fetched together and samples four
  // at a time, so a lane no longer waits on one chained read after another.
  // still: the first contact follows the index directly, so nothing has moved
  // and cells out of reach are skipped before they are read.
  function snowTickContact(snapshot, still, shield) {
    var cell = LIQUID_CELL_DEFAULT;
    return /* wgsl */ `
struct GrainContact { shift:vec2f, velocity:vec2f, support:f32, density:f32, occlusion:f32 };
fn grainContact(rank:u32,i:u32,p:vec4f)->GrainContact {
  let diameter=airParams.wind.z;let origin=gridOrigin();
  let spacing=diameter*(1.-select(0.,affine[i].y,airParams.rig.z>0.));
  let cell=vec2i(floor(p.xy*gp.invCell))-origin;
  var correction=vec2f(0.);var impulse=vec2f(0.);var count=0.;var support=0.;var density=0.;var occlusion=0.;
` + (shield ? /* wgsl */ `
  let flow=flowAt(p.xy);
  var wind=airParams.wind.x;
  if(airParams.rig.z>0.){wind*=smoothstep(-12.,8.,airParams.rig.z-p.y);}
  else{wind+=12.*sin(airParams.wind.y*.43+p.y*.006);}
  var source=-vec2f(wind+flow.x,flow.y-flow.z);
  if(gameP.player.x>.5&&gameP.rocket.x>.5&&gameP.rocket.y>.01){
    source=gameP.player.yz+vec2f(PLAYER_W*.5,PLAYER_H)-p.xy;
  }
  if(length(source)<.0001){source=vec2f(0.,-1.);}else{source=normalize(source);}
  let reach=diameter*2.5;let beam=diameter*.7;let base=max(2.5,reach);
` : '  let base=diameter;\n') + /* wgsl */ `
  let wide=i32(gp.gridW);let high=i32(gp.gridH);
  let columns=vec4i(cell.x)+vec4i(-2,-1,0,1);let last=cell.x+2;
  let open4=(columns>=vec4i(0))&(columns<vec4i(wide));let open=last>=0&&last<wide;
  // Gap from the grain to each column. Border cells hold every stray past them.
  let left4=select((vec4f(columns)+f32(origin.x))*${cell},vec4f(-1e20),columns==vec4i(0));
  let right4=select((vec4f(columns)+f32(origin.x))*${cell}+${cell},vec4f(1e20),columns==vec4i(wide-1));
  let left=select((f32(last)+f32(origin.x))*${cell},-1e20,last==0);
  let right=select((f32(last)+f32(origin.x))*${cell}+${cell},1e20,last==wide-1);
  let gapX4=max(max(left4-p.x,p.x-right4),vec4f(0.));let gapX=max(max(left-p.x,p.x-right),0.);
  for(var y=-2;y<=2;y++){
    let row=cell.y+y;if(row<0||row>=high){continue;}
    let top=select((f32(row)+f32(origin.y))*${cell},-1e20,row==0);
    let bottom=select((f32(row)+f32(origin.y))*${cell}+${cell},1e20,row==high-1);
    let gapY=max(max(top-p.y,p.y-bottom),0.);
` + (still ? /* wgsl */ `
    let within=(base+.01)*(base+.01);if(gapY*gapY>within){continue;}
    let near4=open4&(gapX4*gapX4+gapY*gapY<=vec4f(within));let nearLast=open&&gapX*gapX+gapY*gapY<=within;
    if(!any(near4)&&!nearLast){continue;}
` : '') + /* wgsl */ `
    let at=vec4u(columns+vec4i(row*wide));let atLast=u32(last+row*wide);
    let ca=snowCells[at.x];let cb=snowCells[at.y];let cc=snowCells[at.z];let cd=snowCells[at.w];let heldLast=snowCells[atLast];
    let held4=vec4u(ca.x,cb.x,cc.x,cd.x);let start4=vec4u(ca.y,cb.y,cc.y,cd.y);
` + (still ? /* wgsl */ `
    let hit4=near4&(held4!=vec4u(0u));let hitLast=nearLast&&heldLast.x!=0u;
` : /* wgsl */ `
    let filled4=open4&(held4!=vec4u(0u));let filledLast=open&&heldLast.x!=0u;
    if(!any(filled4)&&!filledLast){continue;}
    let radius4=vec4f(base)+bitcast<vec4f>(vec4u(snowMotion[at.x],snowMotion[at.y],snowMotion[at.z],snowMotion[at.w]))+.01;
    let radiusLast=base+bitcast<f32>(snowMotion[atLast])+.01;
    let hit4=filled4&(gapX4*gapX4+gapY*gapY<=radius4*radius4);let hitLast=filledLast&&gapX*gapX+gapY*gapY<=radiusLast*radiusLast;
`) + /* wgsl */ `
    for(var x=0u;x<5u;x++){
      if(!select(hit4[x&3u],hitLast,x==4u)){continue;}
      let index=select(at[x&3u],atLast,x==4u);
      let n=select(held4[x&3u],heldLast.x,x==4u);let start=select(start4[x&3u],heldLast.y,x==4u);
      let own=rank>=start&&rank-start<n;
      let other=n-select(0u,1u,own);if(other==0u){continue;}
      // Dense buckets read two representatives from each of eight strata.
      let packed=other>16u;var phase=0.;
      if(packed){var h=i*747796405u+index*2891336453u;h=(h^(h>>16u))*2246822519u;phase=f32(h&65535u)/65536.;}
      let total=select(other,16u,packed);
      for(var b=0u;b<total;b+=4u){
        var slot=vec4u(b)+vec4u(0u,1u,2u,3u);var weight=vec4f(1.);
        let used=slot<vec4u(total);
        if(packed){
          let k=slot>>vec4u(1u);let lo=k*other/vec4u(8u);let span=(k+vec4u(1u))*other/vec4u(8u)-lo;
          let population=vec4f(span);weight=population/2.;
          let offset=select(vec4f(phase),vec4f(1.-phase),(slot&vec4u(1u))==vec4u(1u));
          slot=lo+min(vec4u(offset*population),span-vec4u(1u));
        }
        if(own){slot+=select(vec4u(0u),vec4u(1u),slot>=vec4u(rank-start));}
        let seat=slot+vec4u(start);
        let q=mat4x4f(${snapshot}[seat.x],${snapshot}[seat.y],${snapshot}[seat.z],${snapshot}[seat.w]);
        let dx=p.x-vec4f(q[0].x,q[1].x,q[2].x,q[3].x);let dy=p.y-vec4f(q[0].y,q[1].y,q[2].y,q[3].y);
        let d2=dx*dx+dy*dy;
` + (shield ? /* wgsl */ `
        let away=sqrt(d2);
        density+=dot(select(vec4f(0.),(1.-away/2.5)*weight,used&(d2<vec4f(6.25))),vec4f(1.));
        let along=-(dx*source.x+dy*source.y);let across=abs(dx*source.y-dy*source.x);
        occlusion+=dot(select(vec4f(0.),(1.-across/beam)*(1.-away/reach)*weight,
          used&(along>vec4f(0.))&(across<vec4f(beam))&(d2<vec4f(reach*reach))),vec4f(1.));
` : '') + /* wgsl */ `
        let touch=used&(d2<vec4f(spacing*spacing));
        if(!any(touch)){continue;}
        for(var lane=0u;lane<4u;lane++){
          if(!touch[lane]){continue;}
          var normal=vec2f(0.);var distance=0.;
          if(d2[lane]>1e-10){distance=sqrt(d2[lane]);normal=vec2f(dx[lane],dy[lane])/distance;}
          else{
            let j=sortedIdx[seat[lane]];
            var h=min(i,j)*747796405u+max(i,j)*2891336453u;h=(h^(h>>16u))*2246822519u;
            let angle=f32(h&65535u)*.000095875262;normal=vec2f(cos(angle),sin(angle))*select(-1.,1.,i<j);
          }
          let share=weight[lane];
          correction+=normal*(spacing-distance)*.5*share;count+=share;
          let relative=p.zw-q[lane].zw;let closing=min(0.,dot(relative,normal));let normalImpulse=-closing*.5;
          let tangent=relative-normal*dot(relative,normal);let tangentSpeed=length(tangent);
          impulse+=(normal*normalImpulse-tangent*min(.5,.35*normalImpulse/max(tangentSpeed,.00001)))*share;
          if(normal.y<-.35){support=max(support,-normal.y);}
        }
      }
    }
  }
  let scale=1./max(1.,count*.5);
  let shift=correction*scale;
  var velocity=p.zw+impulse*scale;
  let constraint=shift/airParams.rect.w;let constraint2=dot(constraint,constraint);
  let inward=dot(velocity,constraint);
  // Reconcile blocked motion with velocity, without creating outward energy.
  if(inward<0.&&constraint2>1e-12){velocity+=constraint*min(1.,-inward/constraint2);}
  return GrainContact(shift,velocity,support,density,occlusion);
}
`;
  }
  var WGSL_SNOW_TICK_CONTACT = /* wgsl */ `
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) id:vec3u) {
  let rank=id.x;if(rank>=snowIndexed.x){return;}
  let i=sortedIdx[rank];let fl=flag[i];let p=snapshotA[rank];
  if((fl&32u)!=0u){snapshotB[rank]=p;return;}
  let c=grainContact(rank,i,p);let carried=aux[i];
  let state=vec4f(p.xy+c.shift,c.velocity);let support=max(carried.y,c.support);
  var next=state;
  if(outOfRegion(state.xy)){pos[i]=state;aux[i]=vec4f(carried.x,support,p.xy);}
  else{next=grainRest(i,fl,grainSweep(p.xy,state,support),carried.x);}
  snapshotB[rank]=next;
  // The second contact keeps this index. Record how far grains strayed from
  // their cell, so it still looks everywhere they can be.
  let cell=flatCell(p.xy);let c2=vec2i(i32(cell%gp.gridW),i32(cell/gp.gridW));
  var low=(vec2f(c2)+vec2f(gridOrigin()))*CELL;var high=low+vec2f(CELL);
  if(c2.x==0){low.x=-1e20;}if(c2.y==0){low.y=-1e20;}
  if(c2.x==i32(gp.gridW)-1){high.x=1e20;}if(c2.y==i32(gp.gridH)-1){high.y=1e20;}
  let stray=max(max(low-next.xy,next.xy-high),vec2f(0.));
  if(any(stray!=vec2f(0.))){atomicMax(&snowMotion[cell],bitcast<u32>(length(stray)));}
}
`;
  function snowTickSettle(shield) {
    return /* wgsl */ `
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) id:vec3u) {
  let rank=id.x;if(rank>=snowIndexed.x){return;}
  let i=sortedIdx[rank];affine[i].z=0.;
  let fl=flag[i];let p=snapshotB[rank];if((fl&32u)!=0u||outOfRegion(p.xy)){return;}
  let c=grainContact(rank,i,p);let carried=aux[i];
  let state=vec4f(p.xy+c.shift,c.velocity);let support=max(carried.y,c.support);
` + (shield ? '  let density=1.+c.density;affine[i].x=exp(-c.occlusion);\n' : '  let density=carried.x;\n') + /* wgsl */ `
  if(outOfRegion(state.xy)){pos[i]=state;aux[i]=vec4f(density,support,p.xy);return;}
  let moved=grainSweep(p.xy,state,support);
  for(var gi=0;gi<${GS_MAX_GUESTS};gi++){
    let a=gameP.guests[gi*2];let b=gameP.guests[gi*2+1];let padding=select(4.0,0.0,b.x>1.5);
    if(b.x>=0.5&&abs(moved.p.x-a.x)<=a.z+padding&&abs(moved.p.y-a.y)<=a.w+padding){
      pos[i]=vec4f(moved.p,moved.velocity);aux[i]=vec4f(density,moved.support,moved.p);affine[i].z=NEAR_SKIN;return;
    }
  }
  _=grainRest(i,fl,moved,density);
}
`;
  }
  function snowTickGuests() {
    var union = snowTickReplace(snowCompactUnion, '      atomicMax(&snowDispatchArgs[0], pending / 32u + 1u);\n', '');
    return /* wgsl */ `
@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) id:vec3u) {
  let i=id.x;
  // The contacts are done with this tick's totals. The next tick counts again.
  if(i==0u){atomicStore(&snowTally[0],0u);atomicStore(&snowTally[1],0u);}
  if(i>=gp.count){return;}
  let fl=flag[i];if(!isSnow(fl)||affine[i].z!=NEAR_SKIN){return;}
  let state=pos[i];var p=state.xy;var velocity=state.zw;var support=aux[i].y;
  let radius=GRAIN_RADIUS;let r=radius;
  var x=p.x;var y=p.y;var vx=velocity.x;var vy=velocity.y;
` + union + WGSL_SNOW_FINALIZE + '}\n';
  }
  // A blocked grain may have to try eighty routes out of a skin. One lane
  // walking them in turn held up the whole pass, so a workgroup tries them all
  // at once. The choice between clear routes keeps the original order.
  var WGSL_GUEST_ESCAPE = /* wgsl */ `
struct GuestExit { face : vec4<f32>, distance2 : f32, clear : u32 };
var<workgroup> exitPending : u32;
var<workgroup> exitFound : u32;
var<workgroup> exitTries : array<GuestExit, ${GS_MAX_GUESTS * GS_RING}>;
fn guestExitTry(n : u32, insideMask : u32, x : f32, y : f32, r : f32, midpoint : bool) -> GuestExit {
  let none = GuestExit(vec4<f32>(0.0), 0.0, 0u);
  var rings = insideMask;
  for (var skip = n / ${GS_RING}u; skip > 0u; skip = skip - 1u) { rings = rings & (rings - 1u); }
  if (rings == 0u) { return none; }
  let ring = i32(firstTrailingBit(rings));
  let edge = i32(n % ${GS_RING}u);
  let size = i32(gameP.guests[ring * 2 + 1].y);
  if (edge >= size) { return none; }
  let pa = gameP.guestPts[ring * ${GS_RING} + edge];
  let pb = gameP.guestPts[ring * ${GS_RING} + select(edge - 1, size - 1, edge == 0)];
  var face = (pa + pb) * 0.5;
  if (!midpoint) {
    let ex = pb.x - pa.x;
    let ey = pb.y - pa.y;
    let el2 = max(ex * ex + ey * ey, 1e-6);
    face = pa + (pb - pa) * clamp(((x - pa.x) * ex + (y - pa.y) * ey) / el2, 0.0, 1.0);
  }
  let ddx = face.x - x;
  let ddy = face.y - y;
  let dd2 = ddx * ddx + ddy * ddy;
  if (dd2 < 1e-6) { return none; }
  let dl = sqrt(dd2);
  let tx = face.x + ddx / dl * 0.5;
  let ty = face.y + ddy / dl * 0.5;
  if (guestAnyContainsPoint(tx, ty) || !guestExitClear(x, y, tx, ty, r)) { return none; }
  return GuestExit(face, dd2, 1u);
}
`;
  function guestEscapeEntry(name, count, indices, start, begin, respond) {
    var choose = /* wgsl */ `
      for (var n = 0u; n < width; n = n + 1u) {
        let route = exitTries[n];
        if (route.clear != 0u && guestCandidateWins(route.distance2, route.face.x, route.face.y, route.face.z, route.face.w,
                                                    best, choice.x, choice.y, choice.z, choice.w)) {
          best = route.distance2; choice = route.face;
        }
      }
`;
    return /* wgsl */ `
@compute @workgroup_size(64)
fn ` + name + /* wgsl */ `(@builtin(workgroup_id) group : vec3<u32>, @builtin(num_workgroups) groups : vec3<u32>,
    @builtin(local_invocation_index) lane : u32, @builtin(global_invocation_id) own : vec3<u32>) {
` + start + '  if (lane == 0u) { exitPending = atomicLoad(&' + count + '[0]); }\n' + /* wgsl */ `
  let pending = workgroupUniformLoad(&exitPending);
  for (var entry = group.x; entry < pending; entry = entry + groups.x) {
    let i = ` + indices + /* wgsl */ `[entry];
    let fl = flag[i];
    let state = pos[i];
    let cached = snowPrimaryCache[entry];
    var x=state.x;var y=state.y;var vx=state.z;var vy=state.w;
` + begin + /* wgsl */ `
    let width = countOneBits(cached.insideMask) * ${GS_RING}u;
    var best = 1e9;
    var choice = vec4<f32>(x, y, 0.0, 0.0);
    for (var n = lane; n < width; n = n + 64u) { exitTries[n] = guestExitTry(n, cached.insideMask, x, y, r, false); }
    workgroupBarrier();
    if (lane == 0u) {` + choose + /* wgsl */ `
      exitFound = select(0u, 1u, best < 1e9);
    }
    if (workgroupUniformLoad(&exitFound) == 0u) {
      // A floor pinch can block the closest point on every edge. Retry the
      // edge midpoints, rejecting every midpoint hidden inside another guest.
      choice = cached.face;
      for (var n = lane; n < width; n = n + 64u) { exitTries[n] = guestExitTry(n, cached.insideMask, x, y, r, true); }
      workgroupBarrier();
      if (lane == 0u) {` + choose + /* wgsl */ `
      }
    }
    if (lane == 0u) {
      let terrainX=x;let terrainY=y;let terrainVX=vx;let terrainVY=vy;
      var guestProjected=false;
      let guestSoft=cached.soft != 0u;
      let canProject=best < 1e9;
      let gPX=choice.x;let gPY=choice.y;let gFVX=choice.z;let gFVY=choice.w;
      let gdep=select(cached.geometry.y, sqrt(best), canProject);
      let gnx=select(cached.geometry.z, (gPX - x) / gdep, canProject);
      let gny=select(cached.geometry.w, (gPY - y) / gdep, canProject);
      let gtx=select(cached.destination.x, gPX + gnx * 0.5, canProject);
      let gty=select(cached.destination.y, gPY + gny * 0.5, canProject);
      {
` + respond + /* wgsl */ `
    }
    workgroupBarrier();
  }
}
`;
  }
  function snowTickEscape() {
    return WGSL_GUEST_ESCAPE + guestEscapeEntry('main', 'snowFallbackCount', 'snowFallbackIndices',
      // Every indexed grain empties its own cell, so the index is zero again.
      '  if (own.x < gp.count) {\n    let cell = cellOf[own.x];\n    if (cell != NO_CELL) { snowCells[cell] = vec2u(0u); snowMotion[cell] = 0u; }\n  }\n',
      '    var p = state.xy;var velocity = state.zw;var support = aux[i].y;\n    let radius = GRAIN_RADIUS;let r = radius;\n',
      WGSL_SNOW_RESPONSE + WGSL_SNOW_FINALIZE);
  }

  // Per kernel: bindings used, then the shader. Every layout stays within ten
  // storage buffers, which the sparse grid already requires.
  function snowTickKernels() {
    var B = WGSL_SNOW_TICK_BINDINGS, rest = WGSL_SNOW_TICK_SWEEP + snowTickRest();
    var wind = snowTickPart('fn driftCorner(', 'fn grainOutsideRegion('), flow = snowTickPart('fn flowAt(', '@compute');
    return {
      predict: [['affine', 'air', 'cellsAtomic', 'cellOf', 'tally', 'water'], rest + wind + flow + snowTickPredict()],
      allocate: [['affine', 'cellsAtomic', 'cellOf', 'tally'], WGSL_SNOW_TICK_ALLOCATE],
      scatter: [['fallbackCount', 'affine', 'cells', 'cellOf', 'sorted', 'first'], WGSL_SNOW_TICK_SCATTER],
      contact: [['affine', 'airParams', 'cells', 'motionAtomic', 'sorted', 'first', 'second', 'grains'], rest + snowTickContact('snapshotA', true, false) + WGSL_SNOW_TICK_CONTACT],
      settle: [['affine', 'airParams', 'cells', 'motion', 'sorted', 'second', 'grains'], rest + snowTickContact('snapshotB', false, false) + snowTickSettle(false)],
      shield: [['affine', 'air', 'cells', 'motion', 'sorted', 'second', 'grains'], rest + flow + snowTickContact('snapshotB', false, true) + snowTickSettle(true)],
      guests: [['fallbackCount', 'fallbackIndices', 'primary', 'affine', 'tally'], snowTickGuests()],
      escape: [['fallbackCount', 'fallbackIndices', 'primary', 'cells', 'motion', 'cellOf'], snowTickEscape()]
    };
  }

  function buildSnowTick(instance) {
    if (instance.snowTickStarted) return;
    instance.snowTickStarted = true;
    instance.snowTick = null; instance.snowTickError = null;
    instance.snowTickReady = Promise.resolve(false);
    if (!LIQUID_SNOW_TICK || !instance.sparseCapable || instance.curveBoundary || instance.toyNativeFactory) return;
    var dev = instance.device, scopeOpen = false, pipelines = [];
    function failed(error) {
      instance.snowTickError = String(error && error.message || error).slice(0, 240);
      try { console.warn('LiquidWGPU: fused snow tick unavailable, separate kernels stay: ' + instance.snowTickError); } catch (_) {}
      return false;
    }
    try {
      dev.pushErrorScope('validation'); scopeOpen = true;
      var kernels = snowTickKernels(), names = Object.keys(kernels), n = instance.maxParticles;
      var from = WGSL_SNOW_COLLIDE.indexOf('fn terrainSolidAt('), to = WGSL_SNOW_COLLIDE.indexOf('\n@compute', WGSL_SNOW_COLLIDE.indexOf('fn guestExitClear('));
      if (from < 0 || to <= from) throw new Error('snow tick helpers differ');
      var header = WGSL_GAME_PARAMS + WGSL_COLLIDE_PRELUDE + WGSL_GUEST_GEOMETRY + WGSL_SIM_PARAMS + simBind(6) +
        WGSL_SNOW_PRIMARY_CACHE.replace(/@group[^\n]*\n/, '') + WGSL_SNOW_COLLIDE.slice(from, to) + WGSL_SNOW_TICK_COMMON;
      var storage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST;
      function make(label, size, usage) { return dev.createBuffer({ label: label, size: size, usage: storage | (usage || 0) }); }
      // Zero when created, and emptied by the last kernel of every tick.
      instance.buf.snowCells = make('snow.cells', GRID_MAX_CELLS * 8);
      instance.buf.snowMotion = make('snow.cellMotion', GRID_MAX_CELLS * 4);
      instance.buf.snowTally = make('snow.tally', 16, GPUBufferUsage.UNIFORM);
      instance.buf.snowAfter = make('snow.secondSnapshot', n * 16);
      var b = instance.buf;
      var buffers = { 0: instance.paramsBuf, 1: b.pos, 2: b.aux, 3: b.flag, 4: b.terrainMask, 6: instance.simParamsBuf, 7: b.snowFallbackCount,
        8: b.snowFallbackIndices, 9: b.snowFallbackPrimary, 10: b.affine, 11: instance.snowGrainParams, 13: b.snowCells, 14: b.snowMotion,
        15: b.cellOf, 16: b.sortedIdx, 17: b.snowBefore, 18: b.snowAfter, 19: b.snowTally, 20: b.snowTally, 21: b.snowWater };
      var uniform = { 0: 1, 5: 1, 6: 1, 11: 1, 20: 1 }, shared = { allocate: [0], scatter: [0, 1] };
      var tick = {};
      names.forEach(function (name) {
        var declared = kernels[name][0].map(function (key) { return WGSL_SNOW_TICK_BINDINGS[key]; }).join('');
        var used = (shared[name] || [0, 1, 2, 3, 4, 5, 6]).slice();
        declared.replace(/@binding\((\d+)\)/g, function (_, binding) { used.push(+binding); });
        var layout = dev.createBindGroupLayout({ label: 'snow.tick.' + name, entries: used.map(function (binding) {
          var entry = { binding: binding, visibility: GPUShaderStage.COMPUTE };
          if (binding === 12) entry.texture = { sampleType: 'unfilterable-float' };
          else entry.buffer = { type: uniform[binding] ? 'uniform' : binding === 4 ? 'read-only-storage' : 'storage' };
          return entry;
        }) });
        var groups = instance.gameParamsBufs.map(function (game, slot) {
          return dev.createBindGroup({ label: 'snow.tick.' + name + '.' + slot, layout: layout, entries: used.map(function (binding) {
            return { binding: binding, resource: binding === 12 ? instance.snowProjectedAir.createView() : { buffer: binding === 5 ? game : buffers[binding] } };
          }) });
        });
        var descriptor = { label: 'snow.tick.' + name, layout: dev.createPipelineLayout({ bindGroupLayouts: [layout] }),
          compute: { module: dev.createShaderModule({ label: 'snow.tick.' + name, code: header + declared + kernels[name][1] }), entryPoint: 'main' } };
        pipelines.push((dev.createComputePipelineAsync ? dev.createComputePipelineAsync(descriptor) : Promise.resolve(dev.createComputePipeline(descriptor)))
          .then(function (pipeline) { tick[name] = { pipeline: pipeline, groups: groups }; }));
      });
      var validation = dev.popErrorScope(); scopeOpen = false;
      instance.snowTickReady = Promise.all([validation].concat(pipelines)).then(function (results) {
        if (results[0]) return failed(results[0]);
        if (instance.device !== dev) return false;
        instance.snowTick = tick;
        return true;
      }).catch(failed);
    } catch (error) {
      pipelines.forEach(function (p) { p.catch(function () {}); });
      if (scopeOpen) dev.popErrorScope().catch(function () {});
      failed(error);
    }
  }

  // All of one liquid quantum's grain ticks. The last tick's second contact
  // also refreshes shielding, as in the separate path. Working out how
  // sheltered each grain lies costs half as much as the rest of a tick and
  // changes slowly, so a lean host refreshes it every fourth tick and on the
  // frame's last, the one that gets drawn. `after` is how many ticks this
  // frame still owes once these are done.
  function runSnowTicks(instance, substepSlot, ticks, after) {
    if (ticks < 1) return;
    var count = instance.uploadedCount, slot = substepSlot | 0, tick = instance.snowTick;
    var pass = liquidEncoder(instance, 'liquid.snowTicks').beginComputePass({ label: 'snow.ticks' });
    var wide = Math.ceil(count / 256);
    function run(name, groups) {
      pass.setPipeline(tick[name].pipeline);
      pass.setBindGroup(0, tick[name].groups[slot] || tick[name].groups[0]);
      pass.dispatchWorkgroups(groups);
    }
    for (var i = 0; i < ticks; i++) {
      var left = ticks - 1 - i, refresh = instance.leanSteps > 0 ? (left + after) % 4 === 0 : left === 0;
      run('predict', wide); run('allocate', wide); run('scatter', wide); run('contact', wide);
      run(refresh ? 'shield' : 'settle', wide); run('guests', wide); run('escape', Math.ceil(count / 64));
    }
    pass.end();
  }

  function runFrame(instance, dt) {
    var toyExtension = instance.toyNativeExtension;
    var toyMembrane = instance.toyMembrane;
    var materialSlip = instance.materialSlip;
    if (materialSlip && !materialSlip.ready) {
      if (materialSlip.error) throw new Error(materialSlip.error);
      return;
    }
    if (toyMembrane && toyMembrane.error) throw new Error(toyMembrane.error);
    if (toyExtension) {
      if (!toyExtension.ready) { if (toyExtension.error) throw new Error(toyExtension.error); return; }
      toyExtension.validateHost();
      if (toyExtension.inFlight) return;
    }
    // 1. Fold last frame's GPU result into the CPU mirror. Always runs
    // (even on a bad-dt frame) so the buffers free up for the next kick.
    applyReadback(instance);

    // dt clamp — mirror updateLiquids: ignore non-finite / tiny dt, clamp
    // to 0.05 s. Done first so a degenerate dt never reaches oil suction
    // (its pull is dt-scaled) or the uniform.
    var timingAudit=instance.interactiveTimingAudit;
    if(timingAudit)timingAudit.calls++;
    if (!isFinite(dt) || dt <= 0.0005) {if(timingAudit)timingAudit.ignoredCalls++;return;}
    if(timingAudit)timingAudit.inputHostSeconds+=dt;
    var longest = instance.frameSteps ? instance.frameSteps * LIQUID_SUBSTEP_DT / LIQUID_TIMESCALE : 0.05;
    if (dt > longest) {if(timingAudit)timingAudit.clampedHostSeconds+=dt-longest;dt = longest;}
    if(timingAudit)timingAudit.acceptedHostSeconds+=dt;
    // v24.10 — substep the sim like saharan's Water demo. Equilibrium column
    // compression scales as stepDt², so advancing the chain in N small
    // sub-steps (dt/N each) lets a DEEP pool settle at ~rest density instead
    // of over-compressing then detonating into "popcorn" over time. The real
    // fall speed is unchanged (ΔV/frame = GRAVITY·dt is invariant of N) so
    // splashes feel identical. The uniform carries stepDt = dt/N.
    var subSteps;
    var frameSubstepCap = toyExtension && toyExtension.ready && toyExtension.maxSubsteps
      ? Math.min(LIQUID_MAX_SUBSTEPS, toyExtension.maxSubsteps) : instance.frameSteps || LIQUID_MAX_SUBSTEPS;
    if (LIQUID_FIXED_STEP) {
      // v24.124 — fixed-quantum substepping (mirrors updateLiquids): exact
      // LIQUID_SUBSTEP_DT chunks, remainder banked, excess shed past a
      // 2-quantum cap. stepDt is a true constant so the compression
      // equilibrium never moves with frame jitter. v25.29 — dt banks
      // x TIMESCALE (sim playback rate; the bank holds SIM seconds), shed
      // cap scaled with it so the bank still holds ~one 60 Hz frame.
      var quantum = LIQUID_SUBSTEP_DT * (instance.stepScale > 1 ? instance.stepScale : 1);
      liquidStepAcc += dt * LIQUID_TIMESCALE;
      subSteps = Math.floor(liquidStepAcc / quantum);
      if (subSteps > frameSubstepCap) subSteps = frameSubstepCap;
      liquidStepAcc -= subSteps * quantum;
      var remainderCap=quantum * 2 * LIQUID_TIMESCALE;
      if(instance.retainSubquantumRemainder)remainderCap=Math.max(remainderCap,LIQUID_SUBSTEP_DT);
      if (liquidStepAcc > remainderCap) {if(timingAudit)timingAudit.fixedOverflowSimulationSeconds+=liquidStepAcc-remainderCap;liquidStepAcc = remainderCap;}
      if (subSteps <= 0) return;        // banked — nothing to advance this frame
      instance.stepDt = quantum;   // computeGridBounds pushes this into the uniform
    } else {
      subSteps = Math.ceil(dt * LIQUID_TIMESCALE / LIQUID_SUBSTEP_DT);
      if (subSteps < 1) subSteps = 1;
      if (subSteps > frameSubstepCap) {if(timingAudit)timingAudit.variableSubstepCapCalls++;subSteps = frameSubstepCap;}
      instance.stepDt = dt * LIQUID_TIMESCALE / subSteps;   // computeGridBounds pushes this into the uniform
    }

    var L = instance.liquid;
    // 2. Oil-suction (CPU game hook) — reads the mirror, mutates the CPU
    // arrays + oilGallons. Runs CPU-side so the agreed particle count
    // stays the CPU liquidCount (item 4 — oil suction owns removal).
    if (L && typeof L.updateOilSuction === 'function') {
      L.updateOilSuction(dt);
    }

    // 3. Sync game mutations into the resident GPU buffers. On every
    // unchanged frame we skip this entirely and let the GPU keep simulating
    // its own resident state, so the sim advances exactly one dt-step per
    // frame no matter how many frames the async readback round-trip takes.
    //
    // v24.109 — when the particle set DID change (liquidMutationSeq moved:
    // pond fill/drain, oil suction, dig wake), the change now reaches the
    // GPU as a replayed op stream (applyParticleOps / Stage 8b above)
    // instead of a full re-upload of the CPU mirror. The mirror lags the
    // GPU by up to LIQUID_READBACK_EVERY frames, so the old full re-upload
    // snapped every live particle backwards in time on each mutation
    // (stutter/rewind while pumping or crossing pond streaming edges).
    // A FULL upload now happens only on first seed, after a CPU-solver
    // handoff, or as the defensive fallback inside applyParticleOps; it
    // discards the pending ops since it already carries the full truth.
    var count;
    var hasSeq = !!(L && typeof L.getMutationSeq === 'function');
    var seq = hasSeq ? L.getMutationSeq() : 0;
    if (!hasSeq || !instance.residentSeeded) {
      count = uploadParticles(instance, true);
      discardPendingOps(instance);
      instance.lastUploadSeq = seq;
      instance.residentSeeded = count > 0;
    } else if (seq !== instance.lastUploadSeq) {
      count = applyParticleOps(instance);
      instance.lastUploadSeq = seq;
      instance.residentSeeded = count > 0;
    } else {
      count = instance.uploadedCount | 0;
    }
    if (count <= 0) {
      // Nothing to simulate — drop the resident flag so the next particle
      // re-seeds, and bail.
      instance.residentSeeded = false;
      return;
    }
    // 4. Live game state for the wake kernels + the collide miner test.
    writeGameParams(instance, subSteps, true);
    // v14.31 — pull the live camera active-region box from the game's
    // getView hook. computeGridBounds + the kernels' per-particle guard
    // cull water outside it. A missing/degenerate box falls back to the
    // whole-world box (cull nothing — safe).
    var rv = (L && typeof L.getView === 'function') ? L.getView() : null;
    if (rv && isFinite(rv.regionMinX) && isFinite(rv.regionMaxX) &&
        rv.regionMaxX > rv.regionMinX && rv.regionMaxY > rv.regionMinY) {
      instance.regionMinX = rv.regionMinX; instance.regionMinY = rv.regionMinY;
      instance.regionMaxX = rv.regionMaxX; instance.regionMaxY = rv.regionMaxY;
    } else {
      instance.regionMinX = -1e9; instance.regionMinY = -1e9;
      instance.regionMaxX =  1e9; instance.regionMaxY =  1e9;
    }
    // 5. Grid + terrain bounds from the snapshot.
    computeGridBounds(instance, count);
    computeTerrainBounds(instance, count);
    uploadTerrainMask(instance);
    // v15.0 — the hybrid gate: below LIQUID_SPARSE_MIN_CELLS bbox cells
    // the dense chain is cheaper than the sparse bookkeeping, so small
    // settled ponds keep the zero-overhead legacy path and big bboxes get
    // the sparse cap. 2x hysteresis (enter at MIN, exit at MIN/2) so a
    // hovering bbox cannot flap; each dense->sparse entry re-establishes
    // the global-zero invariant via needsDenseClear below.
    if (LIQUID_SPARSE && instance.sparseGridOK &&
        instance.sparseP2GOK && instance.sparseGrid2OK) {
      var cellsNow = instance.grid ? instance.grid.cells : 0;
      var vetoNow = instance.sparseVeto
        ? (cellsNow < LIQUID_SPARSE_MIN_CELLS)
        : (cellsNow < (LIQUID_SPARSE_MIN_CELLS >> 1));
      if (instance.sparseVeto && !vetoNow) { instance.needsDenseClear = true; }
      instance.sparseVeto = vetoNow;
    }
    // v15.0 — a dense->sparse lever flip re-enters the sparse invariant
    // from dense-dirtied buffers (the dense chain start-clears rather than
    // end-clears, so it leaves the last sub-step's counts/accumulators
    // populated). One transfer-queue clear re-establishes global zero.
    if (instance.needsDenseClear) {
      denseClearAll(instance);
      instance.needsDenseClear = false;
    }
    // 6. Encode the complete live chain once. Each stage retains its own
    // compute passes (including sparse indirect-argument copies), while
    // avoiding an encoder and command buffer per stage per substep. The
    // physics uniform is constant throughout this synchronous frame.
    var hasSnow = false, hasLiquid = false, hasOil = false;
    for (var snowIndex = 0; snowIndex < count && !(hasSnow && hasLiquid && hasOil); snowIndex++) {
      var kind = L.arrays.type[snowIndex];
      if (kind === 5) hasSnow = true;
      else { hasLiquid = true; if (kind === 1) hasOil = true; }
    }
    // Shorter prediction steps limit the overlap each contact solve must remove.
    var grainSteps = materialSlip ? 1 : Math.max(1, Math.ceil(instance.stepDt / LIQUID_TIMESCALE * 480));
    var diagnosticsSample = instance.diagnosticsActive ? beginLiquidDiagnostics(instance) : null;
    var fusedSnow = hasSnow && instance.snowTick && LIQUID_SNOW_TICK && !materialSlip && !toyExtension && !diagnosticsSample;
    // Every step gets its share of the frame's ticks, the last ones at the end.
    var snowTotal = fusedSnow && instance.snowRate > 0 ?
      Math.max(1, Math.round(subSteps * Math.min(instance.snowRate, grainSteps))) : subSteps * grainSteps;
    var grainDt = subSteps * instance.stepDt / snowTotal;
    writeSimParams(instance, grainDt, rv && rv.creekY);
    var frameEncoder = instance.device.createCommandEncoder({ label: 'liquid.frame' });
    instance.frameEncoder = frameEncoder;
    // Never carry the zero-field certificate across encoders or grid mappings.
    instance.frameSparseFieldsClear = false;
    function snowBy(steps) { return Math.floor(steps * snowTotal / subSteps); }
    function snowTicks(step) { runSnowTicks(instance, step, snowBy(step + 1) - snowBy(step), snowTotal - snowBy(step + 1)); }
    // The snow's own air and the spacing pass follow slow changes, so a host
    // short of time runs them about 15 times a second, not every frame.
    instance.extrasAge = (instance.extrasAge || 0) + subSteps * instance.stepDt / LIQUID_TIMESCALE;
    var skipExtras = !!instance.thrifty && instance.extrasAge < 0.06;
    if (!skipExtras) instance.extrasAge = 0;
    var wetSnow = hasSnow && hasLiquid && !materialSlip && !toyExtension;
    if (hasSnow) prepareSnowGrains(instance, subSteps * instance.stepDt / LIQUID_TIMESCALE / snowTotal, skipExtras, wetSnow);
    // The fused snow ticks keep their own index, so they need no water pass.
    var idleWater = LIQUID_SKIP_IDLE && fusedSnow && !hasLiquid && !toyMembrane && !instance.toyNativeFactory;
    try {
      if (hasSnow && !instance.snowAirHeld) runSnowBoundary(instance);
      if (toyExtension && toyExtension.ready) toyExtension.beginFrame(frameEncoder);
      if (toyMembrane) toyMembrane.beginFrame(frameEncoder,
        {count:count,h:instance.stepDt,clock:instance.simulationClock + instance.stepDt * subSteps});

      var leanAfter = hasOil || diagnosticsSample ? 0 : leanRun(instance);
      for (var ss = 0; ss < subSteps; ss++) {
        if (idleWater) { snowTicks(ss); continue; }
        var lean = leanAfter > 0 && ss % (leanAfter + 1) !== 0;
        if (toyExtension && toyExtension.ready) toyExtension.beforeSubstep(frameEncoder,
          {h:instance.stepDt,substep:ss,count:count});
        if (toyMembrane) toyMembrane.beforeSubstep(frameEncoder,
          {h:instance.stepDt,substep:ss,count:count});
        if (lean) runLeanClear(instance);
        else {
          // Later full steps in a lean frame only need fresh marks. Spacing,
          // and the cell index it reads, run once a frame.
          var marksOnly = leanAfter > 0 && (ss > 0 || skipExtras) && useSparse(instance);
          buildGrid(instance, ss > 0, false, marksOnly);
          if (!marksOnly && !skipExtras) runDeclump(instance);
        }
        if (toyExtension && toyExtension.ready) toyExtension.constrain(frameEncoder);
        runP2G(instance);
        if (materialSlip) materialSlip.encode(frameEncoder);
        else {
          runGrid2(instance, ss, true, lean);
          runG2P(instance);
        }
        if (toyExtension && toyExtension.ready) {
          toyExtension.constrain(frameEncoder);
          toyExtension.beforeCollision(frameEncoder);
        }
        runCollide(instance, ss);
        if (toyExtension && toyExtension.ready) toyExtension.afterSubstep(frameEncoder);
        if (toyMembrane) toyMembrane.afterSubstep(frameEncoder,
          {h:instance.stepDt,substep:ss,count:count});
        if (wetSnow) {
          // Sample after collision, once per water step, even on lean frames.
          frameEncoder.clearBuffer(instance.buf.snowWater, 0, instance.grid.cells * 2);
          var surface = frameEncoder.beginComputePass({label:'snow.water'});
          surface.setPipeline(instance.snowGrainPipe.waterSurface);
          surface.setBindGroup(0,instance.snowGrainBG);
          surface.dispatchWorkgroups(Math.ceil(count/256));
          surface.end();
        }
        if (hasSnow && materialSlip) materialSlip.beforeGrains(frameEncoder);
        if(hasSnow && materialSlip && materialSlip.encodeGrainContacts){
          runCollide(instance,ss,true,null,true);
          for(var mixedContact=0;mixedContact<4;mixedContact++){
            buildGrid(instance,true,true);
            materialSlip.encodeGrainContacts(frameEncoder);
            runCollide(instance,ss,true,null,true);
          }
        }else if (fusedSnow) {
          snowTicks(ss);
        }else if (hasSnow) for (var grainStep = 0; grainStep < grainSteps; grainStep++) {
          // Terrain, rig and bowl stay on every pass; resident skins are
          // projected once, after the tick's final contact.
          // Slip G2P already advanced grains and saved their sweep origin.
          // Resolve that motion before contacts overwrite aux.zw. Reuse the
          // native swept terrain footprint, without the snow force predictor.
          if (materialSlip) runCollide(instance, ss, true, null, true);
          else runSnowGrains(instance, 'predict', ss, false, true);
          // G2P has consumed the liquid fields. Rebuild only the neighbor
          // index at the grains' predicted positions for contact queries.
          buildGrid(instance, true, true);
          // Two contacts per shorter grain tick, with shielding refreshed at
          // the end of each liquid quantum. Every prediction and contact keeps
          // its terrain and rig boundary solve and legal sweep origin.
          for (var contact = 0; contact < 2; contact++) {
            var finalShield = contact === 1 && grainStep === grainSteps - 1;
            runSnowGrains(instance, finalShield ? 'shield' : 'contacts', ss, contact === 0, contact === 0);
          }
        }
        if (hasSnow && materialSlip) materialSlip.afterGrains(frameEncoder);
      }
      // Clear the last substep's active blocks before its grid mapping moves.
      if (!idleWater) runSparseEndClear(instance);
      if (toyExtension && toyExtension.ready) toyExtension.captureFrame(frameEncoder,
        instance.simulationClock + instance.stepDt * subSteps);
      if (toyMembrane) toyMembrane.captureFrame(frameEncoder,
        {substep:subSteps-1,count:count});
      instance.queue.submit([frameEncoder.finish()]);
      instance.simulationClock += instance.stepDt * subSteps;
      if (toyExtension && toyExtension.ready) toyExtension.afterSubmit();
      if (toyMembrane) toyMembrane.afterSubmit();
      if (diagnosticsSample) finishLiquidDiagnostics(instance, diagnosticsSample);
    } finally {
      // A failed encode must not leave subsequent standalone calls holding
      // an unfinished encoder or suppress their physics-uniform refresh.
      instance.frameEncoder = null;
      instance.frameSparseFieldsClear = false;
      instance.diagnosticsFrame = null;
    }
    // 7. The mirror supports tools, persistence and water-contact melting.
    // Snow motion stays resident and never waits for these snapshots, so
    // jet airflow no longer requests one every frame (that request fed the
    // retired GPU-to-flight handoff; the air solve splats grains on the GPU).
    if ((instance.readbackTick % LIQUID_READBACK_EVERY) === 0) {
      kickReadback(instance, count);
    }
    instance.readbackTick = (instance.readbackTick + 1) | 0;
  }

  /* ---- Stage 7 verification — render from buffer -----------------------
   * Seed the GPU particle buffers from the live CPU liquid state (Stage
   * 1's uploadParticles), draw one frame with the camera state at seed
   * time, and log the drawn count. There is no CPU reference to diff —
   * Stage 7 only builds the renderer; the visual confirmation (the live
   * build owner's playtest + the harness screenshot) is that the surface
   * ponds render as cyan blobs in the expected on-screen location.
   *
   * The camera state is taken from instance.liquid.getView() if the game
   * supplies it (Stage 8 wires the live camera); otherwise a default
   * identity camera frames the seeded particles at the world origin.
   * -------------------------------------------------------------------- */
  function runStage7SelfTest(instance) {
    var L = instance.liquid;
    if (!instance.renderReady) {
      try { console.log('LiquidWGPU Stage 7: render pipeline unavailable — self-test skipped.'); } catch (_) {}
      return;
    }
    if (!L) {
      try { console.log('LiquidWGPU Stage 7: no liquid arrays wired — renderer built, self-test skipped.'); } catch (_) {}
      return;
    }
    var count = uploadParticles(instance);
    if (count === 0) {
      try { console.log('LiquidWGPU Stage 7: 0 live particles — renderer built, self-test deferred.'); } catch (_) {}
      return;
    }
    // Camera at seed time — the game's live view if exposed, else an
    // identity camera over the seeded particles.
    var view = (typeof L.getView === 'function' && L.getView()) || null;
    if (!view) {
      var cv = instance.renderCanvas;
      view = {
        camX: 0, camY: 0, dpr: 1, worldScale: 1,
        canvasW: (cv && cv.width) || 1280,
        canvasH: (cv && cv.height) || 720
      };
    }
    view.count = count;
    var drawn = runRender(instance, view);
    try {
      console.log('LiquidWGPU Stage 7: renderer built — drew ' + drawn +
        ' particles to liquidWGPUCanvas');
    } catch (_) {}
  }

  // Run the P2G scatter in one command encoder:
  //   clearP2GCells -> zero the 5 fixed-point accumulators (per cell)
  //   p2gScatter    -> per particle, splat the 3x3 quadratic stencil
  //   p2gNormalize  -> per cell, cellAeration /= cellMass
  // Assumes uploadParticles() + computeGridBounds() already ran (the
  // Params uniform must carry the current grid + stepDt). P2G does not
  // need the count-sort — the dense stencil index is computed directly.
  function runP2G(instance) {
    if (!instance.p2gReady) return;
    var g = instance.grid;
    if (!g || g.cells <= 0) return;
    var count = instance.uploadedCount | 0;
    var dev = instance.device;
    var P = instance.p2gPipe;
    var cellGroups = Math.ceil(g.cells / WG);
    var partGroups = Math.max(1, Math.ceil(count / WG));
    var enc = liquidEncoder(instance, 'liquid.runP2G');
    if (instance.frameEncoder) instance.frameSparseFieldsClear = false;
    var cp = enc.beginComputePass({ label: 'liquid.p2g' });
    var sparse = useSparse(instance);

    // 1. clearP2GCells — zero accumulators over [0, cells). v15.0 sparse:
    //    SKIPPED — the accumulators are already zero everywhere (the
    //    global-zero invariant; see the end-of-sub-step clear).
    if (!sparse) {
      cp.setPipeline(P.clear);
      cp.setBindGroup(0, instance.p2gBG);
      cp.dispatchWorkgroups(cellGroups);
    }

    if (count > 0) {
      // 2. p2gScatter — per particle: splat the 3x3 stencil.
      cp.setPipeline(P.scatter);
      cp.setBindGroup(0, instance.p2gBG);
      cp.dispatchWorkgroups(partGroups);
    }

    // 3. p2gNormalize — per cell: mass-normalize aeration. v15.0 sparse:
    //    active blocks only, sized by the GPU-written indirect args.
    if (sparse) {
      cp.setPipeline(P.normalizeSparse);
      cp.setBindGroup(0, instance.p2gBG);
      dispatchBlocks(instance, cp);
    } else {
      cp.setPipeline(P.normalize);
      cp.setBindGroup(0, instance.p2gBG);
      cp.dispatchWorkgroups(cellGroups);
    }

    cp.end();
    liquidSubmit(instance, enc);
  }

  // ----- Device init -------------------------------------------------
  // A long queue of synchronous pipeline builds can block the compositor,
  // including frames from the loading worker. Collect the actual programs for
  // this device, then let the driver compile them in parallel. Standalone
  // builders and lazy features outside startup still return synchronously.
  //
  // Optional jobs either have a readiness flag to clear, or use the
  // pipeline itself as their availability check (fallback === true).
  function queuePipeline(instance, target, key, descriptor, fallback, bind) {
    if (instance.startupJobs) {
      instance.startupJobs.push({ target: target, key: key, descriptor: descriptor, fallback: fallback, bind: bind });
      return;
    }
    var dev = instance.device;
    target[key] = descriptor.compute ? dev.createComputePipeline(descriptor) : dev.createRenderPipeline(descriptor);
    if (bind) bind();
  }

  async function compileStartup(instance) {
    var dev = instance.device, jobs = instance.startupJobs;
    instance.startupJobs = null;
    var pending = new Set(jobs);
    function report() {
      var next = pending.values().next().value;
      instance.opts.onStartup(jobs.length - pending.size, jobs.length, next && (next.descriptor.label || next.key));
    }
    report();
    await Promise.all(jobs.map(async function (job) {
      var d = job.descriptor;
      try {
        var pipeline = d.compute ? await dev.createComputePipelineAsync(d) : await dev.createRenderPipelineAsync(d);
        if (instance.failed) throw new Error('Water startup cancelled');
        job.target[job.key] = pipeline;
        if (job.bind) job.bind();
      } catch (error) {
        if (!job.fallback || instance.failed) throw error;
        job.target[job.key] = null;
        if (job.fallback !== true) instance[job.fallback] = false;
        console.warn('LiquidWGPU optional pipeline unavailable:', d.label, error);
      }
      pending.delete(job);
      report();
    }));
  }

  // Async: requestAdapter -> requestDevice, asking for the adapter's
  // max storage-buffer / buffer limits. Mirrors js/particle-life.js.
  // Resolves true on success, false on any failure (CPU fallback).
  function initDevice(instance) {
    var guestUnionOK = runGuestUnionOrderRegression();
    try {
      console.log('LiquidWGPU guest union: ' +
        (guestUnionOK ? 'OK, 6 slot permutations agree.' :
          'FAIL, slot order changes the overlap result.'));
    } catch (_) {}
    if (!guestUnionOK) {
      instance.failed = true;
      return Promise.resolve(false);
    }
    return navigator.gpu.requestAdapter({ powerPreference: 'high-performance' })
      .then(function (adapter) {
        if (!adapter) throw new Error('no WebGPU adapter');
        var requiredLimits = {};
        if (adapter.limits.maxStorageBufferBindingSize) {
          requiredLimits.maxStorageBufferBindingSize = adapter.limits.maxStorageBufferBindingSize;
        }
        if (adapter.limits.maxBufferSize) {
          requiredLimits.maxBufferSize = adapter.limits.maxBufferSize;
        }
        // Stage 3 — the P2G bind group needs 9 storage buffers in one
        // compute stage (4 read-only particle buffers + 5 fixed-point
        // cell accumulators). The WebGPU default maxStorageBuffersPer-
        // ShaderStage is only 8/10, so request the adapter's full limit
        // (same pattern as the binding-size limits above). On an adapter
        // that genuinely caps below 9 the P2G bind-group layout is
        // invalid; buildP2GPipelines detects that and leaves
        // p2gReady=false so the CPU solver keeps driving.
        if (adapter.limits.maxStorageBuffersPerShaderStage) {
          requiredLimits.maxStorageBuffersPerShaderStage =
            adapter.limits.maxStorageBuffersPerShaderStage;
        }
        instance.adapter = adapter;
        // A single workgroup can retain both full 64x64 pressure fields.
        // Request only advertised limits; smaller devices keep the old solve.
        if(adapter.limits.maxComputeWorkgroupStorageSize>=32768){
          requiredLimits.maxComputeWorkgroupStorageSize=32768;
          var airLimit=Math.min(adapter.limits.maxComputeInvocationsPerWorkgroup,
            adapter.limits.maxComputeWorkgroupSizeX);
          var airLanes=airLimit>=1024?1024:airLimit>=512?512:256;
          requiredLimits.maxComputeInvocationsPerWorkgroup=airLanes;
          requiredLimits.maxComputeWorkgroupSizeX=airLanes;
        }
        return adapter.requestDevice({ requiredLimits: requiredLimits });
      })
      .then(async function (device) {
        instance.device = device;
        instance.queue = device.queue;
        // Surface asynchronous shader/bind validation instead of leaving a
        // boot self-test waiting forever on an invalid command buffer.
        device.addEventListener('uncapturederror', function (ev) {
          if (instance.toyNativeExtension) {
            instance.materialStateError = (ev && ev.error && ev.error.message) || 'Native boundary GPU validation failed.';
            instance.toyNativeExtension.error = instance.materialStateError;
            instance.toyNativeExtension.ready = false;
          }
          try {
            console.error('LiquidWGPU WebGPU validation: ' +
              ((ev && ev.error && ev.error.message) || 'unknown error'));
          } catch (_) {}
        });
        instance.deviceReady = true;
        instance.available = true;
        // A lost device permanently drops the GPU path; the game falls
        // back to the CPU solver from the next frame.
        device.lost.then(function (info) {
          if (instance.toyNativeExtension) {
            instance.materialStateError = 'Native boundary GPU device lost: ' + ((info && info.message) || 'unknown reason');
            instance.toyNativeExtension.error = instance.materialStateError;
            instance.toyNativeExtension.ready = false;
          }
          instance.diagnosticsActive = false;
          stopLiquidDiagnostics(instance);
          instance.available = false;
          instance.simActive = false;
          instance.renderActive = false;
          instance.failed = true;
          try { console.warn('LiquidWGPU: device lost —', info && info.message); } catch (_) {}
        });
        try { console.log('LiquidWGPU: device ready (Stage ' + STAGE + ' — CPU solver still driving).'); } catch (_) {}
        // Stage 1 — allocate the particle-state + grid buffers.
        buildBuffers(instance);
        // The game opts into asynchronous startup. Keep the synchronous
        // builder contract for standalone callers and solver fixtures.
        if (instance.opts.onStartup) instance.startupJobs = [];
        // Stage 2 — build the spatial-grid pipelines and self-test the
        // count-sort. Wrapped so a WGSL compile failure can't take down
        // device init (the game keeps the CPU solver either way).
        try {
          buildGridPipelines(instance);
        } catch (e) {
          try { console.log('LiquidWGPU Stage 2: pipeline build failed — ' + ((e && e.message) || e)); } catch (_) {}
        }
        // Stage 3 — build the P2G pipelines and self-test the particle->
        // grid scatter. Independently wrapped for the same reason.
        try {
          buildP2GPipelines(instance);
        } catch (e) {
          try { console.log('LiquidWGPU Stage 3: pipeline build failed — ' + ((e && e.message) || e)); } catch (_) {}
        }
        // Stage 4 — build the pressure + grid-update pipelines and
        // self-test the per-frame chain (P2G -> pressure -> grid update).
        // Independently wrapped — a WGSL compile failure must not take
        // down device init; the game keeps the CPU solver either way.
        try {
          buildGrid2Pipelines(instance);
        } catch (e) {
          try { console.log('LiquidWGPU Stage 4: pipeline build failed — ' + ((e && e.message) || e)); } catch (_) {}
        }
        // Stage 5 — build the G2P pipeline and self-test the full core
        // MPM step (P2G -> pressure -> grid update -> G2P). Independently
        // wrapped for the same reason.
        try {
          buildG2PPipelines(instance);
        } catch (e) {
          try { console.log('LiquidWGPU Stage 5: pipeline build failed — ' + ((e && e.message) || e)); } catch (_) {}
        }
        // Stage 6 — build the collide pipeline and self-test the full
        // per-frame chain with GPU terrain collision (P2G -> pressure ->
        // grid update -> G2P -> collide). Independently wrapped for the
        // same reason.
        try {
          buildCollidePipelines(instance);
        } catch (e) {
          try { console.log('LiquidWGPU Stage 6: pipeline build failed — ' + ((e && e.message) || e)); } catch (_) {}
        }
        // Stage 7 — build the liquidWGPUCanvas + the instanced soft-disc
        // render pipeline, then self-test by drawing the seeded particle
        // buffer once. Independently wrapped — a WGSL compile / canvas-
        // context failure must not take down device init; the game keeps
        // the CPU renderer (renderActive stays false until Stage 8).
        try {
          buildRenderPipeline(instance);
        } catch (e) {
          try { console.log('LiquidWGPU Stage 7: pipeline build failed — ' + ((e && e.message) || e)); } catch (_) {}
        }
        // ---- Stage 8 — flip the GPU path live --------------------------
        // The GPU drives sim + render ONLY if every pipeline the per-frame
        // chain needs is built (buffers + grid + P2G + pressure/grid +
        // G2P + collide for the sim; the render pipeline for the draw). If
        // ANY stage's build failed above, its *Ready flag stayed false and
        // the corresponding flag below stays false — the CPU solver keeps
        // driving. Wrapped so even this last step cannot brick the game.
        try {
          buildReadback(instance);
          // v24.109 — Stage 8b mutation-op replay. Optional: a build
          // failure only means mutations fall back to the old full
          // re-upload, so it must never block the GPU path going live.
          try {
            buildOpsPipeline(instance);
          } catch (eOps) {
            try { console.log('LiquidWGPU Stage 8b: ops-replay pipeline build failed (' + ((eOps && eOps.message) || eOps) + '); mutations fall back to full re-upload.'); } catch (_) {}
          }
        } catch (e) {
          try { console.log('LiquidWGPU Stage 8: readback build failed (' + ((e && e.message) || e) + '); CPU fallback.'); } catch (_) {}
        }
        // Snow normally builds lazily on its first frame. Include it in the
        // same batch for the game so it cannot stall the first scene draw.
        if (instance.opts.warmSnow) buildSnowGrainPipeline(instance);
        if (instance.startupJobs) await compileStartup(instance);
        // Submit checks together: Stage 6 captures its buffers before Stage 7
        // uploads, with no readback continuation in between.
        [runStage1SelfTest, runStage2SelfTest, runStage3SelfTest, runStage4SelfTest,
          runStage5SelfTest, runStage6SelfTest, runStage7SelfTest].forEach(function (test) {
          try { test(instance); } catch (e) { console.warn('LiquidWGPU startup check failed:', e); }
        });
        // v24.112 — the go-live flip is DEFERRED until the Stage 6 self-test's
        // async continuation has settled. That continuation restores its
        // captured post-G2P snapshot into the LIVE particle buffers (its
        // collide-isolation trick); before GPU residency (v14.2) the
        // per-frame re-upload healed that overwrite immediately, but a
        // resident sim kept it forever — the boot CPU classifier's frozen
        // bits rode the restore and left a permanently skipped + invisible
        // slice of the first pond on every boot. The CPU solver simply
        // drives a moment longer while the checks finish.
        var goLive = function () {
          if (instance.failed) return false;
          try {
            var simOK = !!(instance.buffersReady && instance.gridReady &&
              instance.p2gReady && instance.grid2Ready && instance.g2pReady &&
              instance.collideReady);
            if (simOK && instance.readbackReady) {
              instance.simActive = true;
            }
            // renderActive is GATED on simActive: drawing straight from the
            // GPU particle buffers only shows live water if the GPU is also
            // the one advancing it. If the sim stays on the CPU, the render
            // must too (else draw() would blit a frozen GPU snapshot while
            // the CPU solver moves the real particles).
            if (instance.simActive && instance.renderReady) {
              instance.renderActive = true;
            }
            try {
              console.log('LiquidWGPU Stage 8: GPU path ' +
                (instance.simActive ? 'LIVE (sim)' : 'sim-disabled') + ' / ' +
                (instance.renderActive ? 'LIVE (render)' : 'render-disabled') +
                ' — ' + (instance.simActive ? 'GPU' : 'CPU') + ' solver driving' +
                (instance.simActive
                  ? (useSparse(instance)
                      ? ' (v15 sparse block grid — cost scales with wet area, not bbox).'
                      : ' (dense grid — sparse ' +
                        (instance.sparseCapable ? 'off' : 'unavailable') + ').')
                  : '.'));
            } catch (_) {}
          } catch (e) {
            instance.simActive = false;
            instance.renderActive = false;
            try { console.log('LiquidWGPU Stage 8: flip-live failed — ' + ((e && e.message) || e) + ' — CPU fallback.'); } catch (_) {}
          }
          return true;
        };
        // v26.15: Stage 5 also owns an async readback. Do not resolve the
        // public readyPromise, or let a host retune live uniforms, until both
        // verification continuations have finished.
        return Promise.all([
          Promise.resolve(instance.stage5Done),
          Promise.resolve(instance.stage6Done)
        ]).then(goLive, goLive);
      })
      .catch(function (err) {
        instance.failed = true;
        instance.available = false;
        try { console.log('LiquidWGPU: device init failed (' + ((err && err.message) || err) + ') — CPU solver fallback.'); } catch (_) {}
        return false;
      });
  }

  // ----- create(opts) ------------------------------------------------
  // Returns a solver instance. Never throws — on any failure the
  // instance simply reports available=false / simActive=false and the
  // game keeps using its CPU solver.
  //
  // opts.liquid = {
  //   maxParticles : int,
  //   getCount     : () => live particle count,
  //   arrays       : { type,x,y,vx,vy,g00,g01,g10,g11,density,
  //                    aeration,origin,sleeping,frozen,restFrames }
  //                  — the persistent CPU typed arrays (stable refs).
  // }
  function create(opts) {
    opts = opts || {};
    var liquid = opts.liquid || null;
    var instance = {
      stage: STAGE,
      opts: opts,
      liquid: liquid,
      // Steps one frame may take, and lean steps after each full one.
      frameSteps: (opts && opts.frameSteps) | 0, leanSteps: (opts && opts.leanSteps) | 0,
      // Snow ticks per step, 0 for the solver's own three. Ticks always add up
      // to the frame's whole time, so fewer means coarser piles, never slower snow.
      snowRate: (opts && opts.snowRate) || 0,
      maxParticles: (liquid && liquid.maxParticles) || 40000,
      cellSize: (liquid && liquid.cellSize) || LIQUID_CELL_DEFAULT,
      // Sim sub-step (s). Fixed to 1/60 for the Stage-3 self-test; the
      // later sim stages will drive this from the real frame timestep.
      stepDt: (liquid && liquid.stepDt) || (1 / 60),
      // World constants for the Stage-5 G2P world-bounds clamp. Defaults
      // match the game's sluice.js values; carried into the
      // Params uniform so the WGSL kernel can clamp the new position.
      worldCols:      (liquid && liquid.world && liquid.world.COLS)       || 160,
      worldTile:      (liquid && liquid.world && liquid.world.TILE)       || 32,
      worldTotalRows: (liquid && liquid.world && liquid.world.TOTAL_ROWS) || 0,
      // Stage 7 — the main game <canvas>. liquidWGPUCanvas is inserted as
      // its sibling (z-index 4) so the browser composites the liquid layer
      // natively, exactly like the CPU renderer's liquidGLCanvas. May be
      // null (then the render canvas is built detached — still drawable).
      mainCanvas: opts.mainCanvas || (liquid && liquid.mainCanvas) || null,
      // v26.68: bottom clip of the liquid render canvas in CSS px. The
      // game's console HUD needs 36; a host with no bottom HUD passes 0.
      hudInsetPx: (opts.hudInset !== undefined && opts.hudInset !== null) ? +opts.hudInset : 36,
      // Render-only velocity streaks. The game retains its original finish;
      // a host can draw compact moving droplets with dropletStretch: 0.
      dropletStretch: typeof opts.dropletStretch === 'number' && isFinite(opts.dropletStretch)
        ? Math.max(0, Math.min(1, opts.dropletStretch)) : 1,
      // Free-space gap filling is separate from terrain contact wetting.
      surfaceGapBridge: typeof opts.surfaceGapBridge === 'number' && isFinite(opts.surfaceGapBridge)
        ? Math.max(0, Math.min(1, opts.surfaceGapBridge)) : 1,
      // Render-only parcel reconstruction; simulation density is untouched.
      surfaceFromPositions: !!opts.surfaceFromPositions,
      // Healthy parcel spacing for demo fluids; the game keeps its original
      // emergency-only correction and allocates no optional snapshot.
      particleRegularization: opts.particleRegularization === true,
      adapter: null,
      device: null,
      queue: null,
      buf: null,
      paramsBuf: null,
      paramsHost: null,
      paramsHostF: null,    // f32 view aliasing paramsHost's ArrayBuffer
      gameParamsBuf: null,  // GameParams uniform — game-coupled state (Stage 8)
      gameParamsBufs: null, // one immutable GameParams uniform per substep (v26.13)
      gameParamsHost: null, // f32 staging view for GameParams (Stage 8)
      simParamsBuf: null,   // SimParams uniform — live fluid-feel physics (v14.26)
      simParamsHost: null,  // f32 staging view for SimParams (v14.26)
      rb: null,             // readback mirror buffers pos/affine/aux/flag (Stage 8)
      readbackReady: false, // readback mirror buffers built (Stage 8)
      readbackPending: false,  // a readback mapAsync is in flight (Stage 8)
      readbackResolved: false, // the in-flight readback map has resolved (Stage 8)
      readbackCount: 0,     // particle count of the pending readback (Stage 8)
      simulationClock: 0,  // completed GPU simulation time, excluding idle frames
      readbackCaptureTime: 0,
      readbackAppliedTime: -Infinity,
      readbackApplyGen: 0,
      staging: null,
      pipe: null,           // grid compute pipelines (Stage 2)
      bg: null,             // grid bind group (Stage 2)
      p2gPipe: null,        // P2G compute pipelines (Stage 3)
      p2gBG: null,          // P2G bind group (Stage 3)
      grid2Pipe: null,      // pressure + grid-update pipelines (Stage 4)
      pressureBG: null,     // pressure bind group (Stage 4)
      gridUpdateBG: null,   // grid-update bind group (Stage 4)
      gridUpdateBGs: null,  // per-substep guest-pose bind groups (v26.13)
      gridBoundaryBG: null, // grid-boundary bind group (Stage 4b, v14.3)
      g2pPipe: null,        // G2P compute pipeline (Stage 5)
      g2pBG: null,          // G2P bind group (Stage 5)
      collidePipe: null,    // collide compute pipeline (Stage 6)
      collideBG: null,      // collide bind group (Stage 6)
      collideBGs: null,     // per-substep guest-pose bind groups (v26.13)
      renderCanvas: null,   // liquidWGPUCanvas — the <canvas> (Stage 7)
      renderCtx: null,      // its webgpu context (Stage 7)
      renderFormat: null,   // preferred canvas format (Stage 7)
      renderPipeline: null, // instanced soft-disc render pipeline (Stage 7)
      renderBG: null,       // render bind group (Stage 7)
      renderParamsBuf: null,// RenderParams uniform buffer (Stage 7)
      renderParamsHost: null,// f32 staging view for RenderParams (Stage 7)
      grid: null,           // {originX,originY,w,h,cells,capped} per build
      terrain: null,        // {originCol,originRow,w,h,tiles,capped} per build
      // v14.31 — active-region cull box (world px). Initialized to a box that
      // encloses the whole world so the boot self-tests (Stages 1-8) cull
      // nothing; runFrame overwrites it per frame with the live camera region.
      regionMinX: -1e9, regionMinY: -1e9,
      regionMaxX:  1e9, regionMaxY:  1e9,
      buffersReady: false,
      gridReady: false,     // grid pipelines + bind group built
      p2gReady: false,      // P2G pipelines + bind group built
      grid2Ready: false,    // pressure + grid-update pipelines built
      g2pReady: false,      // G2P pipeline + bind group built
      collideReady: false,  // collide pipeline + bind group built
      renderReady: false,   // render canvas + pipeline built (Stage 7)
      surfReady: false,         // v24.113 — surface-render pipelines built (Stage 7b)
      surfFieldPipeline: null,  // v24.113 — particle -> density-field splat pipeline
      surfSupportPipeline: null, surfSupportTex: null, surfSupportView: null,
      surfReconstructPipeline: null, surfReconstructBGL: null, surfReconstructBG: null,
      surfAirMaskPipeline: null, surfAirMaskBG: null, surfAirModel: null,
      surfAirArgs: null, surfAirArgsPipeline: null, surfAirArgsBG: null,
      surfCompositePipeline: null, // v24.113 — field -> canvas threshold composite
      surfDropletPipeline: null,   // v26.16 — field-coverage droplet pass
      surfGrainPipeline: null,     // grains blend after every water droplet
      surfDropletBGL: null,        // v26.16 — params + particles + density field
      surfDropletBG: null,         // v26.16 — rebuilt with the field texture
      surfCompositeBGL: null,   // v24.113 — composite bind-group layout
      surfCompositeBG: null,    // v24.113 — composite bind group (rebuilt with the texture)
      surfTex: null,            // v24.113 — offscreen rgba16float density field
      surfTexView: null,        // v24.113 — its view
      surfTexW: 0, surfTexH: 0, // v24.113 — current field texture size
      toyNativeFactory: opts.toyNativeExtension || null,
      curveBoundaryFactory: opts.curveBoundaryFactory || null,
      uploadedCount: 0,
      lastUploadSeq: -1,     // v14.2 — liquidMutationSeq at the last upload
      residentSeeded: false, // v14.2 — GPU buffers hold a live particle set
      awakeCount: -1,        // v14.4 — awake-particle tally from the last readback (-1 = unknown)
      censusSeq: -1,         // particle mutation sequence represented by those counts
      fastCount: 0,          // v24.145 — awake particles above LIQUID_FAST_VSQ (state machine signal)
      sleepingCount: -1,     // v17.89 — settled (on-screen) tally from the last readback
      frozenCount: -1,       // v17.89 — off-screen tally from the last readback
      readbackTick: 0,       // v14.5 — runFrame counter gating the readback cadence
      readbackSeq: 0,        // v24.109 — mutation seq at the last readback kick (apply discards on mismatch)
      stage5Done: null,      // v26.15, Stage 5 readback promise; readyPromise waits before host retuning
      stage6Done: null,      // v24.112 — Stage 6 self-test continuation promise; Stage 8 go-live waits on it
      opsBuf: null,          // v24.109 — mutation-op stream buffer (Stage 8b)
      opsParamsBuf: null,    // v24.109 — {opsLen, startCount} uniform
      opsHost: null,         // v24.109 — f32 staging for the op stream
      opsParamsHost: null,   // v24.109 — u32 staging for the ops uniform
      opsPipe: null,         // v24.109 — single-thread replay pipeline
      opsBG: null,           // v24.109 — replay bind group
      opsReady: false,       // v24.109 — ops-replay path available (else full re-upload)
      frameEncoder: null,   // shared only during the synchronous live frame
      frameSparseFieldsClear: false, // known-zero liquid fields in the current encoder
      diagnosticsActive: false,
      diagnosticsBuffer: null,
      diagnosticsFrame: null,
      diagnosticsPending: false,
      diagnosticsGeneration: 0,
      diagnosticsLastAt: -Infinity,
      diagnosticsLatest: null,
      diagnosticsError: null,
      terrainMaskWords: 0,   // last uploaded mask length; zero forces the first transfer
      // v15.0 — sparse active-block grid state.
      sparseCapable: false,  // device grants >= 10 storage buffers/stage
      sparseGridOK: false,   // sparse grid-layout pipelines built
      sparseP2GOK: false,    // sparse p2g-layout pipelines built
      sparseGrid2OK: false,  // sparse grid2 + boundary pipelines built
      sparseVeto: false,     // per-frame hybrid gate: small bbox -> dense
      needsDenseClear: false,// re-zero everything before the next frame
      activeBlocks: -1,      // last readback's active-block count (-1 unknown)
      deviceReady: false,   // requestDevice resolved
      available: false,     // WebGPU usable
      failed: false,        // unrecoverable — stay on CPU fallback
      simActive: false,     // GPU drives updateLiquids()  (flips on at Stage 8)
      renderActive: false,  // GPU drives drawLiquids()    (flips on at Stage 7/8)
      readyPromise: null,
      // --- methods ---
      // Stage 8 — the live per-frame GPU sim step. updateLiquids() in
      // sluice.js delegates here when simActive is true. The
      // whole GPU path is wrapped: any runtime error flips simActive +
      // renderActive false so the CPU solver takes over from the next
      // frame — the fallback must always hold; a GPU fault never bricks
      // the game.
      syncReadback: function () {
        if (instance.simActive) applyReadback(instance);
      },
      getReadbackAge: function () {
        return Math.max(0, instance.simulationClock - instance.readbackAppliedTime);
      },
      // Opt-in pressure companions decode the exact selected native uniform,
      // rather than duplicating lane constants or interpolating another pose.
      getGuestUniformLayout: function () {
        return Object.freeze({lanes:GS_PARAM_LANES,slots:frameSlots(instance),
          maxGuests:GS_MAX_GUESTS,ringPoints:GS_RING,
          metaBase:GS_META_BASE,ringBase:GS_RING_BASE});
      },
      // Totals count queue visits across the whole sampled frame, not unique
      // particles. Peaks are the largest individual batch. Terrain-only snow
      // batches have no guest queues and are counted separately. Sampling
      // does not wait for GPU work and publishes no more than one frame/sec.
      setDiagnosticsActive: function (value) {
        var active = !!value;
        if (active === instance.diagnosticsActive) return;
        instance.diagnosticsActive = active;
        instance.diagnosticsLatest = null;
        instance.diagnosticsError = null;
        if (!active) stopLiquidDiagnostics(instance);
      },
      getDiagnostics: function () {
        var row = instance.diagnosticsLatest;
        var age = row ? Math.max(0, liquidDiagnosticsNow() - row.atMs) : null;
        var result = row ? Object.assign({}, row) : {};
        result.active = instance.diagnosticsActive;
        result.available = instance.available && instance.simActive;
        result.pending = instance.diagnosticsPending;
        result.sampleIntervalMs = LIQUID_DIAGNOSTICS_INTERVAL_MS;
        result.ageMs = age;
        result.valid = !!(row && result.active && result.available && !row.partial &&
          !instance.diagnosticsError && age <= LIQUID_DIAGNOSTICS_INTERVAL_MS * 3);
        result.error = instance.diagnosticsError;
        return result;
      },
      setPressureModel: function (model) {
        if (model && (typeof model.encode !== 'function' || typeof model.setEnabled !== 'function')) {
          throw new Error('Invalid opt-in liquid pressure model.');
        }
        if (instance.pressureModel && instance.pressureModel !== model) instance.pressureModel.setEnabled(false);
        instance.pressureModel = model || null;
        instance.materialStateError = null;
      },
      // No companion resources or shader changes exist unless a toy opts in.
      setToyMembrane: function (companion) {
        if (companion && typeof companion.beforeSubstep !== 'function') throw new Error('Invalid native membrane companion.');
        instance.toyMembrane = companion || null;
        instance.materialStateError = null;
      },
      configureMaterialSlip: function (options) {
        if (typeof opts.materialSlipFactory !== 'function')
          return Promise.reject(new Error('Material slip was not registered at engine creation.'));
        return instance.readyPromise.then(function () {
          if (!instance.simActive || instance.toyMembrane || instance.pressureModel && instance.pressureModel.enabled)
            throw new Error('Material slip needs the native liquid grid without another phase model.');
          if (instance.materialSlip) instance.materialSlip.destroy();
          var model = opts.materialSlipFactory(instance, Object.assign({}, options, {
            restDensity:LIQUID_DENSITY, cellSize:LIQUID_CELL_DEFAULT, fixedScale:FIXED_SCALE,
            gridMaxCells:GRID_MAX_CELLS
          }));
          instance.materialSlip = model;
          instance.materialStateError = null;
          return model.readyPromise.then(function () { return model; });
        });
      },
      clearMaterialSlip: function () {
        if (instance.materialSlip) {
          instance.materialSlip.destroy();
          instance.materialStateError = null;
        }
      },
      configureToyNative: function (options) {
        if (typeof opts.toyNativeExtension !== 'function') {
          return Promise.reject(new Error('Toy native extension was not registered at creation.'));
        }
        return instance.readyPromise.then(function () {
          if (!instance.simActive) throw new Error('The native liquid engine is unavailable.');
          if (instance.toyNativeExtension) instance.toyNativeExtension.destroy();
          var extension = opts.toyNativeExtension(instance, options || {});
          var retired = false;
          var destroy = extension.destroy;
          extension.destroy = function () {
            retired = true;
            return destroy.apply(extension, arguments);
          };
          instance.toyNativeExtension = extension;
          instance.toyNativeDomain = {minX:0,minY:0,maxX:options.width,maxY:options.height};
          return extension.readyPromise.then(function () {
            if (retired || instance.toyNativeExtension !== extension) throw new Error('Toy native configuration was retired.');
            return extension;
          });
        });
      },
      prepareMaterialState: function (options) {
        // Activation may follow a newly constructed apparatus or existing
        // resident water. Apply authored deltas before resetting its EOS.
        var liquid = instance.liquid;
        var seq = liquid.getMutationSeq();
        var count = liquid.getCount();
        if (!Number.isInteger(count) || count < 0 || count > instance.maxParticles) {
          throw new Error('Water material activation count is invalid.');
        }
        if (!instance.residentSeeded || options && options.reset === true) {
          count = uploadParticles(instance, true);
          discardPendingOps(instance);
        } else if (seq !== instance.lastUploadSeq) {
          count = applyMaterialParticleOps(instance, liquid.takeOps(), count);
        }
        instance.lastUploadSeq = seq;
        instance.residentSeeded = count > 0;
        // The initialization kernel reads Grid.count before the next grid
        // build. Update that lane without disturbing its existing mapping.
        instance.paramsHost[0] = count;
        instance.queue.writeBuffer(instance.paramsBuf, 0, instance.paramsHost, 0, 1);
        return count;
      },
      // Call first thing in a frame, before anything is drawn or simulated.
      beginFrame: function () { if (instance.renderActive) beginLakePicture(instance); },
      update: function (dt) {
        if (!instance.simActive || instance.materialStateError) return;
        try {
          runFrame(instance, dt);
        } catch (e) {
          if (instance.materialSlip) {
            instance.materialStateError = (e && e.message) || String(e);
            instance.materialSlip.error = instance.materialStateError;
            instance.materialSlip.ready = false;
            return;
          }
          if (instance.toyMembrane) {
            instance.materialStateError = (e && e.message) || String(e);
            instance.toyMembrane.error = instance.materialStateError;
            return;
          }
          if (instance.toyNativeExtension) {
            instance.materialStateError = (e && e.message) || String(e);
            instance.toyNativeExtension.error = instance.materialStateError;
            instance.toyNativeExtension.ready = false;
            return;
          }
          if (instance.pressureModel && instance.pressureModel.enabled && instance.pressureModel.preserveMaterialState) {
            instance.materialStateError = (e && e.message) || String(e);
            instance.pressureModel.error = instance.materialStateError;
            return;
          }
          instance.diagnosticsActive = false;
          stopLiquidDiagnostics(instance);
          instance.simActive = false;
          instance.renderActive = false;
          try { console.warn('LiquidWGPU Stage 8: runtime error in sim step — ' + ((e && e.message) || e) + ' — reverting to CPU solver.'); } catch (_) {}
        }
      },
      // Stage 7/8 — render the GPU particle buffer to liquidWGPUCanvas.
      // `view` carries the camera + canvas state { camX, camY, dpr,
      // worldScale, canvasW, canvasH, viewW?, viewH?, count? }. Zero CPU
      // readback — the vertex shader reads buf.pos/aux/flag directly. When
      // called with no view (the game's drawLiquids() does), the live
      // camera is pulled from the getView hook and the draw count is the
      // GPU buffers' uploaded count. Wrapped like update() — a render
      // fault flips renderActive false (the CPU renderer takes over).
      // Returns the drawn particle count (0 if the renderer is not built).
      draw: function (view) {
        if (!instance.renderActive && !view) {
          // Direct harness call (Stage-7 self-test passes its own view)
          // still works; the live game path is gated on renderActive.
        }
        try {
          if (!view) {
            var L2 = instance.liquid;
            view = (L2 && typeof L2.getView === 'function' && L2.getView()) || {};
            if (view.count === undefined) view.count = instance.uploadedCount | 0;
          }
          return runRender(instance, view);
        } catch (e) {
          instance.renderActive = false;
          try { console.warn('LiquidWGPU Stage 8: runtime error in render — ' + ((e && e.message) || e) + ' — reverting to CPU renderer.'); } catch (_) {}
          return 0;
        }
      },
      // v14.25 — live render-look setter. Mutates one of the module's
      // LIQUID_* colour / alpha / particle-size render vars by name; the
      // next per-frame RenderParams fill picks it up — NO shader recompile
      // (the render shader reads colours from the uniform). `name` is the
      // var name WITHOUT the LIQUID_ prefix, e.g. 'WATER_R'. Unknown names
      // are a no-op. Particle SIZE is already uniform-fed; it is included
      // here for a single uniform tuning entry point.
      setRenderParam: function (name, value) {
        try {
          var v = +value;
          if (!isFinite(v)) return;
          switch (name) {
            case 'WATER_R':              LIQUID_WATER_R = v; break;
            case 'WATER_G':              LIQUID_WATER_G = v; break;
            case 'WATER_B':              LIQUID_WATER_B = v; break;
            case 'WATER_ALPHA':          LIQUID_WATER_ALPHA = v; break;
            case 'WATER_FOAM_R':         LIQUID_WATER_FOAM_R = v; break;
            case 'WATER_FOAM_G':         LIQUID_WATER_FOAM_G = v; break;
            case 'WATER_FOAM_B':         LIQUID_WATER_FOAM_B = v; break;
            case 'OIL_R':                LIQUID_OIL_R = v; break;
            case 'OIL_G':                LIQUID_OIL_G = v; break;
            case 'OIL_B':                LIQUID_OIL_B = v; break;
            case 'OIL_ALPHA':            LIQUID_OIL_ALPHA = v; break;
            case 'WATER_PARTICLE_SIZE':  LIQUID_WATER_PARTICLE_SIZE = v; break;
            case 'OIL_PARTICLE_SIZE':    LIQUID_OIL_PARTICLE_SIZE = v; break;
            // v24.113 — surface render (field + threshold compositing).
            case 'SURFACE_RENDER':       LIQUID_SURFACE_RENDER = v; break;
            case 'SURFACE_THRESH':       LIQUID_SURFACE_THRESH = v; break;
            // v26.57 gap bridge + contact wetting (composite edge only)
            case 'SURF_BRIDGE':          LIQUID_SURF_BRIDGE = v < 0 ? 0 : (v > 2 ? 2 : v); break;
            case 'SURF_BRIDGE_R':        LIQUID_SURF_BRIDGE_R = v < 1 ? 1 : (v > 8 ? 8 : v); break;
            case 'SURFACE_SOFT':         LIQUID_SURFACE_SOFT = v; break;
            case 'SURFACE_RSCALE':       LIQUID_SURFACE_RSCALE = v; break;
            case 'VOLUME_SPLATS':        instance.volumeSplats = v >= 0.5; break;
            case 'DROPLETS':             LIQUID_DROPLETS = v ? 1 : 0; break;   // v25.32 visible strays/spray
            case 'DROPLET_STRETCH':      instance.dropletStretch = Math.max(0, Math.min(1, v)); break;
            case 'SURFACE_GAP_BRIDGE':   instance.surfaceGapBridge = Math.max(0, Math.min(1, v)); break;
            case 'SURFACE_FROM_POSITIONS': instance.surfaceFromPositions = v >= 0.5; break;
            // v25.57 BATH B1 heat tint (docs/game/BATHHOUSE_PLAN.md): dial
            // the hot-water look for the feel-check; STR 0 kills the tint.
            case 'BATH_TINT_R':          LIQUID_BATH_TINT_R = v; break;
            case 'BATH_TINT_G':          LIQUID_BATH_TINT_G = v; break;
            case 'BATH_TINT_B':          LIQUID_BATH_TINT_B = v; break;
            case 'BATH_TINT_STR':        LIQUID_BATH_TINT_STR = v < 0 ? 0 : v; break;
            case 'DBG_PARTICLES':        LIQUID_DBG_PARTICLES = v ? 1 : 0; break;   // v24.160 particle-proof overlay
            default: break;  // unknown name — no-op
          }
        } catch (_) {}
      },
      // v14.26 — live sim-physics setter. Mutates one of the module's
      // LIQUID_* fluid-feel physics vars by name; the next writeSimParams()
      // (run at the top of runGrid2 / runG2P / runCollide) pushes it into
      // the SimParams uniform, so the GPU compute kernels pick it up on the
      // very next sim step — NO shader recompile (the kernels read `sp`).
      // `name` is the var name WITHOUT the LIQUID_ prefix, e.g. 'GRAVITY'.
      // Unknown names are a no-op. Mirrors setRenderParam.
      setBathBowls: function (bowls) {
        var data = new Float32Array(20);
        for(var i=0;i<Math.min(5,bowls.length);i++){
          var b=bowls[i];if(b && b.every(Number.isFinite) && b[1]>b[0] && b[3]>0)data.set(b,i*4);
        }
        instance.bathBowls=data;
      },
      setBathThermal: function (data) {
        if (!data || data.length !== 296) { instance.bathThermal = null; return; }
        // The conserved field owns bath heat. Apply this on the receiving
        // backend too, including one initialized after the room was opened.
        LIQUID_BATH_ON = 0; LIQUID_BATH_BUOY = 0; LIQUID_BATH_TINT_STR = 0;
        if (!instance.bathThermal) instance.bathThermal = new Float32Array(296);
        instance.bathThermal.set(data);
      },
      getTimingState: function () {
        return {fixedStep:LIQUID_FIXED_STEP,accumulator:liquidStepAcc,substepDt:LIQUID_SUBSTEP_DT,maxSubsteps:LIQUID_MAX_SUBSTEPS,
          timeScale:LIQUID_TIMESCALE,gravity:LIQUID_MATS && LIQUID_MATS[0] ? LIQUID_MATS[0].gravity : LIQUID_GRAVITY,moduleSharedAccumulator:true,retainSubquantumRemainder:!!instance.retainSubquantumRemainder,
          audit:instance.interactiveTimingAudit ? Object.assign({},instance.interactiveTimingAudit) : null};
      },
      getSimParam: function (name) {
        if(name==='GRAVITY')return LIQUID_MATS && LIQUID_MATS[0] ? LIQUID_MATS[0].gravity : LIQUID_GRAVITY;
        if(name==='TIMESCALE')return LIQUID_TIMESCALE;
        if(name==='MAX_VEL')return LIQUID_MAX_VEL;
        if(name==='BURST_DAMP')return LIQUID_BURST_DAMP;
        if(name==='AIR_DRAG')return LIQUID_AIR_DRAG;
        return undefined;
      },
      setSimParam: function (name, value) {
        try {
          var v = +value;
          if (!isFinite(v)) return;
          switch (name) {
            case 'RETAIN_SUBQUANTUM_REMAINDER':
              if(v){instance.retainSubquantumRemainder=true;if(!instance.interactiveTimingAudit)instance.interactiveTimingAudit={calls:0,ignoredCalls:0,inputHostSeconds:0,acceptedHostSeconds:0,clampedHostSeconds:0,fixedOverflowSimulationSeconds:0,variableSubstepCapCalls:0,parameterResetSimulationSeconds:0};}
              else{delete instance.retainSubquantumRemainder;delete instance.interactiveTimingAudit;}
              break;
            // grav / pressure
            // v24.169 — also update the LIQUID_MATS row so the change reaches
            // the GPU: writeSimParams() sources MATS[0].gravity each frame, so
            // setting only LIQUID_GRAVITY left the kernel on the boot value
            // (the old "gravity is compile-time baked" gotcha). Now live.
            case 'GRAVITY':              LIQUID_GRAVITY = v; if (LIQUID_MATS && LIQUID_MATS[0]) LIQUID_MATS[0].gravity = v; break;
            case 'OIL_GRAVITY':          LIQUID_OIL_GRAVITY = v; if (LIQUID_MATS && LIQUID_MATS[1]) LIQUID_MATS[1].gravity = v; break;
            case 'PRESSURE_STIFF':       LIQUID_PRESSURE_STIFF = v; break;
            case 'OIL_PRESSURE_STIFF':   LIQUID_OIL_PRESSURE_STIFF = v; break;
            // aeration (foam) — water + oil
            case 'AERATION_BLUR':        LIQUID_AERATION_BLUR = v; break;
            case 'AERATION_DAMP':        LIQUID_AERATION_DAMP = v; break;
            case 'OIL_AERATION_BLUR':    LIQUID_OIL_AERATION_BLUR = v; break;
            case 'OIL_AERATION_DAMP':    LIQUID_OIL_AERATION_DAMP = v; break;
            case 'AERATION_THRESHOLD':     LIQUID_AERATION_THRESHOLD = v; break;
            case 'OIL_AERATION_THRESHOLD': LIQUID_OIL_AERATION_THRESHOLD = v; break;
            case 'AERATION_COEFF':         LIQUID_AERATION_COEFF = v; break;
            case 'OIL_AERATION_COEFF':     LIQUID_OIL_AERATION_COEFF = v; break;
            // damping / motion
            // v26.15: writeSimParams sources these three lanes from the
            // material table, so updating only the legacy scalar left the GPU
            // frozen at its boot damping/motion values. That made every live
            // RAW/lively push a no-op on WebGPU while CPU fallback obeyed it.
            case 'DAMPING':              LIQUID_DAMPING = v; if (LIQUID_MATS && LIQUID_MATS[0]) LIQUID_MATS[0].damping = v; break;
            case 'OIL_DAMPING':          LIQUID_OIL_DAMPING = v; if (LIQUID_MATS && LIQUID_MATS[1]) LIQUID_MATS[1].damping = v; break;
            case 'GRID_VISC':            LIQUID_GRID_VISC = v; break;
            // v26.53 two-scale quiet filter. These values affect only
            // low-energy body water; they never resize the renderer or alter time.
            case 'QUIET_VISC':           LIQUID_QUIET_VISC = v < 0 ? 0 : (v > 0.2 ? 0.2 : v); break;
            case 'QUIET_SPEED':          LIQUID_QUIET_SPEED = v < 1 ? 1 : v; break;
            case 'QUIET_SHEAR':          LIQUID_QUIET_SHEAR = v < 1 ? 1 : v; break;
            case 'QUIET_DRAG':           LIQUID_QUIET_DRAG = v < 0 ? 0 : (v > 0.05 ? 0.05 : v); break;
            // v26.54 eddy dissipation + floor boundary layer (turb lanes)
            case 'TURB_VISC':            LIQUID_TURB_VISC = v < 0 ? 0 : (v > 0.95 ? 0.95 : v); break;
            case 'TURB_REF':             LIQUID_TURB_REF = v < 1 ? 1 : v; break;
            case 'FLOOR_REACH':          LIQUID_FLOOR_REACH = v < 0 ? 0 : (v > 1 ? 1 : v); break;
            case 'KNEE_W':               LIQUID_KNEE_W = v < 0 ? 0 : (v > 0.5 ? 0.5 : v); break;   // v26.55 EOS knee hinge
            case 'REACH_VY':             LIQUID_REACH_VY = v < 0 ? 0 : (v > 1 ? 1 : v); break;   // v26.61 vertical-reach floor
            case 'CALM_LOCAL':           LIQUID_CALM_LOCAL = v ? 1 : 0; break;   // v26.63 per-cell calm field mode
            case 'REACH_FLOOR':          LIQUID_REACH_FLOOR = v < 0 ? 0 : (v > 1 ? 1 : v); break; // v26.64 local-mode reach floor
            case 'DECLUMP_ON':           LIQUID_DECLUMP_ON = v ? 1 : 0; break;   // v24.185 anti-clump on/off
            // v24.173 Old-Faithful — speed cap + speed-gated burst damp (g2pC)
            case 'MAX_VEL':              LIQUID_MAX_VEL = v < 0 ? 0 : v; break;
            // v25.41 — shallow-popcorn root fix (feel lanes)
            case 'COHESION':             LIQUID_COHESION = v < 0 ? 0 : (v > 1 ? 1 : v); break;
            case 'AIR_DRAG':             LIQUID_AIR_DRAG = v < 0.9 ? 0.9 : (v > 1 ? 1 : v); break;
            case 'PRESSURE_MAX_DV':      LIQUID_PRESSURE_MAX_DV = v < 0 ? 0 : v; break;
            case 'LIP_FRICTION':         LIQUID_LIP_FRICTION = v < 0.9 ? 0.9 : (v > 1 ? 1 : v); break;   // v25.45 ledge spill
            case 'BURST_DAMP':           LIQUID_BURST_DAMP = v; break;
            case 'BURST_GATE_LO':        LIQUID_BURST_GATE_LO = v; break;
            case 'BURST_GATE_HI':        LIQUID_BURST_GATE_HI = v; break;
            // v24.145 — calm ramp (g2pB.w): 0 stimulated .. 1 settled; the
            // game's liquidStateTick pushes this (fround-quantized) per
            // frame. GRID_VISC above also receives the calm-BLENDED value
            // per frame from the same tick (the gm lever's pristine target
            // lives game-side in 020).
            // v25.56 BATHHOUSE B1 (docs/game/BATHHOUSE_PLAN.md): the
            // heat channel. BATH_ON also gates the heatNormalize dispatch.
            case 'BATH_ON':              LIQUID_BATH_ON = v ? 1 : 0; break;
            case 'BATH_EXCHANGE':        LIQUID_BATH_EXCHANGE = v < 0 ? 0 : (v > 1 ? 1 : v); break;
            case 'BATH_COOL':            LIQUID_BATH_COOL = v < 0 ? 0 : v; break;
            case 'BATH_BUOY':            LIQUID_BATH_BUOY = v; break;
            case 'BATH_SRC_X0':          LIQUID_BATH_SRC_X0 = v; break;
            case 'BATH_SRC_Y0':          LIQUID_BATH_SRC_Y0 = v; break;
            case 'BATH_SRC_X1':          LIQUID_BATH_SRC_X1 = v; break;
            case 'BATH_SRC_Y1':          LIQUID_BATH_SRC_Y1 = v; break;
            case 'BATH_SRC_T':           LIQUID_BATH_SRC_T = v < 0 ? 0 : (v > 2 ? 2 : v); break;
            case 'BATH_SRC_RATE':        LIQUID_BATH_SRC_RATE = v < 0 ? 0 : (v > 1 ? 1 : v); break;
            case 'CALM':                 LIQUID_CALM = v < 0 ? 0 : (v > 1 ? 1 : v); break;
            // v24.124 — fixed-quantum substepping toggle (runFrame host
            // partitioning, not a SimParams lane); reset the bank on flip
            case 'FIXED_STEP':           LIQUID_FIXED_STEP = v ? 1 : 0; if(instance.interactiveTimingAudit)instance.interactiveTimingAudit.parameterResetSimulationSeconds+=liquidStepAcc; liquidStepAcc = 0; break;
            // v25.29 — sim playback rate (runFrame host partitioning, not a
            // SimParams lane); reset the bank so the flip is clean
            case 'TIMESCALE':            LIQUID_TIMESCALE = (v > 0 && isFinite(v)) ? v : 1; if(instance.interactiveTimingAudit)instance.interactiveTimingAudit.parameterResetSimulationSeconds+=liquidStepAcc; liquidStepAcc = 0; break;
            // v24.120 debug kit — bit 1 no-sleep, bit 2 no-brake (coll.w)
            case 'DBG_FLAGS':            LIQUID_DBG_FLAGS = v & 3; break;
            // v24.120 debug kit — CPU-mirror refresh cadence in frames (not
            // a SimParams lane; the DBG_DRAW overlay samples the mirror)
            case 'DBG_READBACK_EVERY':   LIQUID_READBACK_EVERY = Math.max(2, Math.min(120, v | 0)); break;
            case 'WATER_MOTION_SCALE':   LIQUID_WATER_MOTION_SCALE = v; if (LIQUID_MATS && LIQUID_MATS[0]) LIQUID_MATS[0].motionScale = v; break;
            // grid-boundary — wall bounce + floor/wall friction (water + oil)
            case 'WALL_BOUNCE_IN':       LIQUID_WALL_BOUNCE_IN = v; break;
            case 'WALL_BOUNCE_EDGE':     LIQUID_WALL_BOUNCE_EDGE = v; break;
            case 'FLOOR_FRICTION':       LIQUID_FLOOR_FRICTION = v; break;
            case 'WALL_FRICTION':        LIQUID_WALL_FRICTION = v; break;
            case 'OIL_WALL_BOUNCE_IN':   LIQUID_OIL_WALL_BOUNCE_IN = v; break;
            case 'OIL_WALL_BOUNCE_EDGE': LIQUID_OIL_WALL_BOUNCE_EDGE = v; break;
            case 'OIL_FLOOR_FRICTION':   LIQUID_OIL_FLOOR_FRICTION = v; break;
            case 'OIL_WALL_FRICTION':    LIQUID_OIL_WALL_FRICTION = v; break;
            // terrain restitution
            case 'BOUNCE_WATER':         LIQUID_BOUNCE_WATER = v; break;
            case 'BOUNCE_OIL':           LIQUID_BOUNCE_OIL = v; break;
            // Fused snow tick on/off (a dispatch-path flag, not a SimParams lane).
            case 'SNOW_TICK': LIQUID_SNOW_TICK = v ? 1 : 0; break;
            // Leave the water passes out of a pool that holds only snow.
            case 'SKIP_IDLE': LIQUID_SKIP_IDLE = v ? 1 : 0; break;
            // Tiled surface composite on/off, for pixel comparisons.
            case 'SURFACE_TILES': LIQUID_SURFACE_TILES = v ? 1 : 0; break;
            // v15.0 — sparse block grid on/off (a dispatch-path flag, not a
            // SimParams lane). Live A/B: 1 = sparse active-block chain
            // (shipping default), 0 = the dense full-bbox chain. A
            // dense->sparse flip must re-establish the global-zero
            // invariant (dense start-clears rather than end-clears), so
            // runFrame runs one denseClearAll first.
            case 'SPARSE':
              var wasSparse = LIQUID_SPARSE;
              LIQUID_SPARSE = v ? 1 : 0;
              if (!wasSparse && LIQUID_SPARSE) { instance.needsDenseClear = true; }
              break;
            // v15.0 — hybrid-gate threshold (bbox cells; dense below,
            // sparse at/above; exit at half). 0 = always sparse.
            case 'SPARSE_MIN_CELLS':
              LIQUID_SPARSE_MIN_CELLS = Math.max(0, v | 0);
              break;
            default: break;  // unknown name — no-op
          }
        } catch (_) {}
      },
      // v15.0 — dev perf probe: run the live sim chain `frames` times,
      // serializing each frame against onSubmittedWorkDone, and resolve
      // with the average wall ms per frame (CPU encode + full GPU solve),
      // the active-block count and the grid size. Call from the console:
      //   LiquidWGPU.last.bench(120).then(console.log)
      // Flip water.SPARSE 0/1 between runs for the A/B. Advances the real
      // sim (it IS the live chain), so bench on settled water.
      bench: function (frames, dt) {
        if (!instance.simActive) { return Promise.resolve(null); }
        var n = Math.max(1, frames | 0 || 60);
        var d = (typeof dt === 'number' && dt > 0) ? dt : (1 / 60);
        var seq = Promise.resolve();
        var t0 = 0;
        var step = function () {
          runFrame(instance, d);
          return instance.queue.onSubmittedWorkDone();
        };
        seq = seq.then(function () { t0 = performance.now(); });
        for (var k = 0; k < n; k++) { seq = seq.then(step); }
        return seq.then(function () {
          return {
            sparse: !!useSparse(instance),
            frames: n,
            msPerFrame: (performance.now() - t0) / n,
            activeBlocks: instance.activeBlocks,
            gridCells: instance.grid ? instance.grid.cells : 0,
            particles: instance.uploadedCount | 0
          };
        });
      },
      uploadParticles: function () { return uploadParticles(instance); },
      // Stage 2 — rebuild the spatial grid from the current particle
      // buffers. Caller is expected to uploadParticles() first; the
      // bbox is recomputed from the CPU snapshot each build.
      buildGrid: function () {
        var n = uploadParticles(instance);
        if (n > 0 || (instance.grid && instance.grid.cells > 0)) {
          computeGridBounds(instance, n);
          buildGrid(instance);
        }
        return n;
      },
      // Stage 3 — upload + build the grid + run the P2G scatter. The
      // later sim stages chain runP2G into the full per-frame step;
      // exposed now for harness use.
      runP2G: function () {
        var n = uploadParticles(instance);
        if (n > 0 || (instance.grid && instance.grid.cells > 0)) {
          computeGridBounds(instance, n);
          buildGrid(instance);
          runP2G(instance);
        }
        return n;
      },
      // Stage 4 — upload + build the grid + run P2G + the pressure/grid
      // chain (P2G -> clearDV -> pressure -> grid update). Exposed for
      // harness use; Stage 5's runG2P chains G2P on after this.
      runGrid2: function () {
        var n = uploadParticles(instance);
        if (n > 0 || (instance.grid && instance.grid.cells > 0)) {
          computeGridBounds(instance, n);
          buildGrid(instance);
          runP2G(instance);
          runGrid2(instance);
        }
        return n;
      },
      // Stage 5 — upload + build the grid + run the full core MPM step:
      // buildGrid -> P2G -> clearDV -> pressure -> gridUpdate -> g2p.
      // The later sim stages chain this as the per-frame step; exposed
      // now for harness use.
      runG2P: function () {
        var n = uploadParticles(instance);
        if (n > 0 || (instance.grid && instance.grid.cells > 0)) {
          computeGridBounds(instance, n);
          buildGrid(instance);
          runP2G(instance);
          runGrid2(instance);
          runG2P(instance);
        }
        return n;
      },
      // Stage 6 — upload + build the grid + run the full per-frame step
      // with GPU terrain collision: buildGrid -> P2G -> clearDV ->
      // pressure -> gridUpdate -> g2p -> collide. The terrain tile rect is
      // recomputed from the particle snapshot each call and the solidity
      // mask refilled (via the game's fillTerrainSolid hook) + uploaded
      // before the collide kernel. The later sim stages chain this as the
      // per-frame step; exposed now for harness use.
      runCollide: function () {
        var n = uploadParticles(instance);
        if (n > 0 || (instance.grid && instance.grid.cells > 0)) {
          computeGridBounds(instance, n);
          computeTerrainBounds(instance, n);
          uploadTerrainMask(instance);
          buildGrid(instance);
          runP2G(instance);
          runGrid2(instance);
          runG2P(instance);
          runCollide(instance);
        }
        return n;
      },
      dispose: function () {
        if (instance.materialSlip) instance.materialSlip.destroy();
        if (instance.toyNativeExtension) {
          instance.toyNativeExtension.destroy();
          instance.toyNativeExtension = null;
        }
        instance.sparseGridFusionRequest=null;instance.sparseClearFusion=null;instance.snowIndexResetFusion=null;
        instance.snowBoundaryFusedRequest=null;instance.snowBoundaryFused=null;
        if (instance.pressureModel && typeof instance.pressureModel.destroy === 'function') {
          instance.pressureModel.destroy();
          instance.pressureModel = null;
        }
        instance.diagnosticsActive = false;
        stopLiquidDiagnostics(instance);
        if (instance.buf) {
          for (var k in instance.buf) {
            if (instance.buf[k]) { try { instance.buf[k].destroy(); } catch (_) {} }
          }
        }
        if (instance.curveBoundary) instance.curveBoundary.destroy();
        if (instance.paramsBuf) { try { instance.paramsBuf.destroy(); } catch (_) {} }
        if (instance.gameParamsBufs) {
          for (var gb = 0; gb < instance.gameParamsBufs.length; gb++) {
            try { instance.gameParamsBufs[gb].destroy(); } catch (_) {}
          }
        }
        if (instance.simParamsBuf) { try { instance.simParamsBuf.destroy(); } catch (_) {} }
        if (instance.renderParamsBuf) { try { instance.renderParamsBuf.destroy(); } catch (_) {} }
        dropLakeTargets(instance);
        if (instance.surfSnowTex) { try { instance.surfSnowTex.destroy(); } catch (_) {} }
        if (instance.surfSupportTex) { try { instance.surfSupportTex.destroy(); } catch (_) {} }
        if (instance.surfAirArgs) { try { instance.surfAirArgs.destroy(); } catch (_) {} }
        if (instance.snowAirTexture) { try { instance.snowAirTexture.destroy(); } catch (_) {} }
        if (instance.snowProjectedAir) { try { instance.snowProjectedAir.destroy(); } catch (_) {} }
        if (instance.snowGrainParams) { try { instance.snowGrainParams.destroy(); } catch (_) {} }
        if (instance.snowRenderPos) { try { instance.snowRenderPos.destroy(); } catch (_) {} }
        if (instance.snowRenderFlags) { try { instance.snowRenderFlags.destroy(); } catch (_) {} }
        if (instance.terrainRenderBuf) { try { instance.terrainRenderBuf.destroy(); } catch (_) {} }
        if (instance.terrainRenderTex) { try { instance.terrainRenderTex.destroy(); } catch (_) {} }
        // Stage 8 — the readback mirror buffers. Unmap any in-flight map
        // before destroy (destroying a mapped buffer is fine, but unmap
        // keeps the teardown clean).
        if (instance.rb) {
          for (var rk in instance.rb) {
            if (instance.rb[rk]) {
              try { instance.rb[rk].unmap(); } catch (_) {}
              try { instance.rb[rk].destroy(); } catch (_) {}
            }
          }
        }
        // Stage 7 — drop the render canvas from the DOM + unconfigure it.
        if (instance.renderCanvas) {
          try {
            if (instance.renderCtx) instance.renderCtx.unconfigure();
            if (instance.renderCanvas.parentElement) {
              instance.renderCanvas.parentElement.removeChild(instance.renderCanvas);
            }
          } catch (_) {}
        }
        instance.opsParallelRequest=null;instance.opsParallel=null;
        if (instance.device) { try { instance.device.destroy(); } catch (_) {} }
        instance.available = false;
        instance.simActive = false;
        instance.renderActive = false;
        instance.renderReady = false;
      }
    };

    if (typeof navigator === 'undefined' || !navigator.gpu) {
      instance.failed = true;
      instance.readyPromise = Promise.resolve(false);
      try { console.log('LiquidWGPU: navigator.gpu unavailable — CPU solver fallback.'); } catch (_) {}
      return instance;
    }

    instance.readyPromise = initDevice(instance);
    // v15.0 — console/dev handle to the newest instance (the game keeps
    // its own reference in a closure): LiquidWGPU.last.bench(120),
    // LiquidWGPU.last.setSimParam('SPARSE', 0), LiquidWGPU.last.activeBlocks.
    api.last = instance;
    return instance;
  }

  var api = { create: create, stage: STAGE, last: null,
    createLocal: function(options) { return liquidEngine(true).create(options); } };
  return api;
})(false);
