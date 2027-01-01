  /* ---- Init ---- */

  function init(savedGrid, migrating) {
    devKit = null;
    lunarReset();
    devWaterStop();
    if (introPhase === 'done') beginSceneLoading('Preparing your mine');
    mineralLiquidReset();
    bathServiceReset();
    skySlimeReset();
    if (typeof watchReset === 'function') watchReset();
    surfaceSlimesSeeded = false;
    surfaceSlimeDevSeeded = false;
    surfaceSlimeGuests.length = 0;
    siphonReset();
    liquidParticles = [];
    liquidCount = 0;
    liquidOps.length = 0;          // v24.109 — stale mutation ops die with the old world
    liquidOpsOverflow = false;
    // v24.109 — force the GPU to re-sync to the (now empty) particle set on
    // the next frame. Without this the resident GPU buffers kept simulating
    // and drawing the OLD world's water after a restart until the first
    // add/remove happened to bump the seq.
    liquidMutationSeq++;
    liquidGridCount = 0;
    liquidSurfacePools = { water: null, oil: null };
    surfacePondBasins = [];
    liquidHashFrame++;
    if (liquidHashFrame === 0 || liquidHashFrame > 2000000000) {
      liquidHashStamp.fill(0);
      liquidHashFrame = 1;
    }
    oilGallons = 0;
    oilSuckFx = [];
    oilTankWarnTimer = 0;
    // Reset the day/night cycle so every run starts at the same time of day.
    // The ?tod= boot lever (020) wins when present — screenshot harnesses
    // need the override to survive this reset.
    timeOfDay = (TOD_BOOT >= 0) ? TOD_BOOT : TIME_OF_DAY_START;
    moonPhase = MOON_PHASE_START;
    var driftStart, drifts = !savedGrid && SAVE_DISABLED && /[?&]drifts=([123])(?:&|$)/.exec(window.location.search);
    var winter = !!drifts || (SAVE_DISABLED && /[?&]blasts=1(?:&|$)/.test(window.location.search));
    rainReset(winter || rainNewWorldEnabled(), winter || snowNewWorldEnabled());
    if (savedGrid) {
      // saveApply restores the lakes, weather, residents and lighting from
      // this grid. The rig and transient systems below still need a reset.
      world = savedGrid;
    } else {
      generateWorld();
      if (typeof hollowsGenerate === 'function') hollowsGenerate();
      if (typeof watershedGenerate === 'function') watershedGenerate();
      if (typeof valleyGenerate === 'function') valleyGenerate();
      rainSeedLakes();
      if (drifts) driftStart = drifts[1] === '3' ? seedSnowShaft() : seedDrivingBanks(drifts[1] === '2');
      else snowSeedWorld();
      lightingInit();
    }
    terrainChunkCache = {};
    terrainChunkCount = 0;
    terrainChunkUseTick = 0;
    terrainChunkRebuildsThisFrame = 0;
    terrainWarmupFrames = 3;
    terrainChunkRebuildBoostFrames = 0;
    introPhase = 'warmup';
    introHoldTimer = 0.2;
    introSettledFrames = 0;
    introWarmupFramesRun = 0;
    terrainClearedKinds = {};
    money = 0;
    rigExhaustReset();
    cargo = [];
    paydirtReset();
    teleporters = 0;
    teleportFx = null;
    balloons = 0;
    bombsSmall = 0;
    bombsLarge = 0;
    reserveFuel = 0;
    explosions = [];
    liveBombs = [];
    combatInit();             // enemy turrets across the zones + the rig auto-turret (085-combat.js)
    damageFlashT = 0;
    shopScroll = 0;
    shopDrag = null;
    roverMode = null;
    upgrades = { drillLevel: 1, fuelLevel: 1, hullLevel: 1, cargoLevel: 1, heatLevel: 0, shieldLevel: 0, vertLevel: 0, pumpLevel: 0, boosterLevel: 1, diveLevel: 0, scoopLevel: 0 };
    maxCargo = getMaxCargo();
    maxFuel = getMaxFuel();
    if (typeof p3Reset === 'function') p3Reset();
    // Snap the camera straight to spawn on the first frame instead of lerping
    // in from the world origin. The boot scroll would otherwise freeze the
    // spawn lake off-screen on the way in (frozen liquid isn't rendered), so
    // it would never appear; snapping keeps it in-region and visible.
    cam.snap = true;
    player = {
      // Start under the mill spillway, above the shallow aquifer.
      x: (DECK_CENTER_COL - 6) * TILE + TILE / 2 - PLAYER_W / 2,
      y: DECK_ROW * TILE - PLAYER_H,
      vx: 0, vy: 0,
      fuel: maxFuel,
      hull: getMaxHull(),
      onGround: false,
      onCeiling: false,
      dir: 1,
      thrusting: false,
      refueling: false,
      squash: 0,
      // ---- New movement state for the world-class platformer feel ----
      // thrustSpool: 0..1 — smooths jet ignition so taps and holds both feel
      //   responsive without snapping vy on the very first frame
      // coyoteT: seconds since last grounded contact; lets a jet press just
      //   after walking off a ledge still "count" (prevents the "I pressed
      //   it but nothing happened" feel)
      // jetBufferT: seconds since the player most recently pressed jet —
      //   if they hit it slightly early before landing/contact, the buffer
      //   carries the intent forward
      // edgeMoveL/R/U/D: per-frame "just pressed" snapshots used for instant
      //   tap-kicks on directional input
      // airTime: how long since onGround was true; powers landing fx scaling
      // peakFallVy: tracks max downward velocity during the current air time
      //   so we can scale landing fx to the actual fall, not the post-impact vy
      thrustSpool: 0,
      thrustVecX: 0,
      thrustVecY: -1,
      flightTilt: 0,
      flightTiltVel: 0,
      bodyTiltRender: 0,
      coyoteT: 0,
      jetBufferT: 0,
      edgeMoveL: false,
      edgeMoveR: false,
      edgeMoveU: false,
      edgeMoveD: false,
      lastMoveL: false,
      lastMoveR: false,
      lastMoveU: false,
      lastMoveD: false,
      airTime: 0,
      peakFallVy: 0,
      wasSideSlipping: false,
      // Drill bite-through glide. Position-targeted, NOT velocity-targeted:
      // on tile-break we set a target distance (one tile) and direction;
      // each frame we advance player.x/y along an eased curve directly,
      // checking solidAt before each step so the glide aborts cleanly if a
      // wall is in the way. Velocity, gravity, friction, and player input
      // are completely untouched by the glide — no fighting state.
      // Down direction skips the glide entirely; gravity handles it.
      drillGlideT: 0,
      drillGlideDur: 0,
      drillGlideDir: null,
      drillGlideDist: 0,
      drillGlideTraveled: 0,
      // Perpendicular-axis lock during the glide. For u/d drills we hold
      // x at the column center; for l/r drills we hold y at the row top.
      // Without this, ambient input or gravity could drift the rig off
      // the drill axis mid-glide and into adjacent geometry.
      drillGlideLockX: null,
      drillGlideLockY: null,
      // Brief rest between consecutive drills. Mostly matters for downward
      // chains where gravity drops the rig onto the next tile instantly —
      // without this, mining straight down feels like an uncontrolled fall.
      drillCooldownT: 0,
      // Render position trails the logical position with a quick lerp.
      // Snaps from corner-correction nudges catch up over a few frames
      // visually instead of teleporting the sprite.
      renderX: 0,
      renderY: 0,
      // v14.1 — Trade Board commodity inventory. Map of itemKey -> count.
      // Forward-compatible: the Board station writes here on a buy/sell;
      // the rest of the game does not read it yet (economy comes later).
      // Defaults to {} so older saves missing the field still load.
      tradeGoods: {},
      // True while the rig is resting on a jello blob (movement owns grounding).
      onJello: false,
      // Everything else play writes here. A field added later changes the
      // object's layout under all the code compiled for it (steadyNumbers).
      softLoad: 0, softPlow: 0, softImpact: 0, softCoast: false, softSlope: 0, softCompression: 0, softSand: 0,
      waterFrac: 0, waterFlowVx: 0, waterFlowVy: 0, divePower: 0, diveEntryVy: 0, jetForce: 0, tremor: 0,
      jelloGroundT: 0, jelloImpactVy: 0, jelloCarryVx: undefined, jelloSurfLP: undefined,
      slideAssistT: 0, slideTargetX: null, _groundWas: false, _thrustWas: false, _jDeepLast: 0, _jStuckT: 0, _jSplT: undefined,
    };
    if (drifts) {
      player.x = driftStart - PLAYER_W * .5;
      if (drifts[1] === '3') player.y = (SKY_ROWS + 8) * TILE - PLAYER_H;
      tutorialDone = true;
      upgrades.scoopLevel = 1;
      p3.hints = false;
    }
    steadyNumbers(player);
    if (!player.tradeGoods) player.tradeGoods = {};
    player.renderX = player.x;
    player.renderY = player.y;
    drilling = null;
    gameOver = false;
    deathInfo = null;
    minerWrecks.length = 0;
    applyDeathPenalty._done = false;
    applyDeathPenalty._fee = 0;
    gameWon = false;
    deathPhaseT = 0;
    shopDoorT = 0;
    shopOpen = false;
    restartConfirmT = 0;
    clearAllSmokeVisuals();
    drillAnim.angle = -0.065;
    drillAnim.targetAngle = drillAnim.angle;
    drillAnim.extension = 0;
    drillAnim.targetExtension = 0;
    drillAnim.stroke = null;
    drillAnim.reach = drillModel(upgrades.drillLevel).wheel ? 7 : DRILL_STANDOFF;
    drillAnim.facing = drillAnim.withdraw = 0;
    drillAnim.alignX = drillAnim.shift = drillAnim.dip = drillAnim.pitch = drillAnim.omega = 0;
    drillAnim.guardHold = drillAnim.guardSlide = 0;
    drillAnim.coneSpin = 0;
    initSurfaceWind();
    depthRecord = 0;
    gameStartedAt = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    lastLayer = null;
    layerBanner = null;
    drillBlockMsgCool = 0;
    magmaWarnTimer = 0;
    fuelWarnTimer = 0;
    cargoFullWarnTimer = 0;
    msgAlert = false;
    floaters = [];
    miningReset();
    autoSellFlash = null;
    msgText = '';
    msgTimer = 0;
    if (typeof radioMsgReset === 'function') radioMsgReset();   // radio channel (058)
    // Dev harness (v24.108): ?pondtest=1 boots the rig on the shore of the
    // nearest surface pond, so pond streaming + the born-settled fill can be
    // screenshotted headlessly (and playtested) without hunting for a pond.
    // cam.snap above already snaps the camera to the teleported spawn.
    // v24.125 — ?wdbg=NAME:V,NAME:V queues water gm-lever sets for headless
    // A/B runs (no keyboard): names are water-group lever names, applied via
    // gm.set on the first liquid update (070). Pairs with ?pondtest=1.
    var wdbgM = window.location.search.match(/[?&]wdbg=([^&]+)/);
    if (wdbgM) pondTestWdbg = decodeURIComponent(wdbgM[1]);
    var ptModeM = window.location.search.match(/[?&]pondtest=([1234])/);
    if (surfacePonds && surfacePonds.length && ptModeM) {
      pondTestMode = true;
      pondTestKind = +ptModeM[1];   // v24.143 — 3 = shore spawn + timed breach (070);
                                    // v24.157 — 4 = shore spawn + PERMANENT hard stim
                                    // (the fly-in explosion repro: calm pinned at 0, the
                                    // lively dissipation floor must hold the EOS pump
                                    // bounded on a fresh fill indefinitely)
      var ptBest = surfacePonds[0], ptD = Infinity;
      for (var pti = 0; pti < surfacePonds.length; pti++) {
        var ptCx = (surfacePonds[pti].cL + surfacePonds[pti].cR + 1) * 0.5 * TILE;
        var ptd = Math.abs(ptCx - player.x);
        if (ptd < ptD) { ptD = ptd; ptBest = surfacePonds[pti]; }
      }
      if (ptModeM[1] === '2') {
        // v24.125 — ?pondtest=2: float the rig mid-pond (the owner's actual
        // idle pose; the bobbing hull is a continuous disturbance source the
        // shore spawn never exercises).
        player.x = (ptBest.cL + ptBest.cR + 1) * 0.5 * TILE - PLAYER_W * 0.5;
        player.y = (SKY_ROWS - 2) * TILE;
      } else {
        player.x = (ptBest.cL - 3) * TILE;
        player.y = SKY_ROWS * TILE - PLAYER_H - 2;
      }
      player.renderX = player.x;
      player.renderY = player.y;
    }
    // Dev harness (v24.132, mirrors ?pondtest=): ?alt=N boots the rig N world
    // px above the surface line (clamped into the sky), falling free — so the
    // horizon-limb ascent look can be screenshotted headlessly at any
    // altitude. Pairs with ?tod= (020) for the sunset/sunrise window. Not a
    // play lever: gravity owns the rig immediately, so shoot early.
    var altBootM = window.location.search.match(/[?&]alt=(\d+)/);
    if (altBootM) {
      // Negative y is legal airspace — the world grid ends at row 0 but
      // flight continues above it (space transition starts ~1000 px up).
      player.y = SKY_ROWS * TILE - PLAYER_H - Math.min(6000, +altBootM[1]);
      player.vy = 0;
      player.renderX = player.x;
      player.renderY = player.y;
    }
    if(typeof watchPreparePractice==='function')watchPreparePractice();
    // Saved mines get their kit once all of the earned equipment is restored.
    if (devMode && !savedGrid && !migrating) devFitRig();
  }

  // Fuel capacity per tier. Front-loaded curve (v11.35) so the first
  // upgrade is meaningful and the player isn't stuck at a small tank.
  // Optional levels let both stores preview exactly what the rig will use.
  function getMaxFuel(lv) {
    if (lv == null) lv = upgrades.fuelLevel;
    var caps = [0, 55, 90, 135, 185, 245, 330];
    if (lv >= caps.length) return caps[caps.length - 1];
    if (lv < 1) return caps[1];
    return caps[lv];
  }
  // v25.49 booster thrust multiplier per tier. 5 levels; tier 1 = 1.0 (the
  // designed flyTune baseline; a fresh run flies the intended default feel).
  // The ONE flight model reads this EVERYWHERE: each rocket tier speeds the
  // climb and hardens the fall-catch above ground and underground alike (the
  // old v24.59 "sky is upgrade-independent" rule retired with the modes).
  // Each step clears the ~15% just-noticeable threshold.
  // Tunable; index = upgrades.boosterLevel.
  var BOOST_THRUST_MULT = [0, 1.00, 1.15, 1.35, 1.60, 1.90];
  function getBoosterThrustMult(lv) {
    if (lv == null) lv = upgrades.boosterLevel || 1;
    if (lv >= BOOST_THRUST_MULT.length) return BOOST_THRUST_MULT[BOOST_THRUST_MULT.length - 1];
    if (lv < 1) return BOOST_THRUST_MULT[1];
    return BOOST_THRUST_MULT[lv];
  }
  // v25.49: sustained vertical climb speed (px/s) at the current booster tier,
  // i.e. the force-vs-gravity equilibrium of the ONE flight model. Computed
  // LIVE from flyTune (no duplicated numbers to drift), so the fuel-to-surface
  // marker tracks both rocket upgrades and any live lever tuning.
  function getUndergroundClimbSpeed() {
    var F = flyTune.climbForce * getBoosterThrustMult();
    var G = flyTune.gravity * (1 - flyTune.gravRelief);   // gravity while thrusting
    var v = Math.abs(flyTune.climbTerm) * (1 - G / Math.max(1, F));
    return v > 40 ? v : 40;   // floor so a weak tune never blows up the estimate
  }
  function getMaxHull(lv) { return BASE_HULL + ((lv == null ? upgrades.hullLevel : lv) - 1) * 60; }
  function getMaxCargo(lv) { return 5 + ((lv == null ? upgrades.cargoLevel : lv) - 1) * 4; }
  function getOilTankCapacity() {
    var lv = upgrades.pumpLevel || 0;
    if (lv <= 0) return 0;
    return [0, 24, 58, 120][Math.min(3, lv)];
  }
  function getOilPumpRange() {
    var lv = upgrades.pumpLevel || 0;
    if (lv <= 0) return 0;
    return [0, 76, 112, 152][Math.min(3, lv)];
  }
  // v25.61 — how much tougher the shaft filler is at a given row. Dirt/stone
  // only; 1.0 at/above TERRAIN_HARD_START, ramping linearly to TERRAIN_HARD_MAX
  // at TERRAIN_HARD_FULL and holding. 1 tile = 1 m, so depth = row - SKY_ROWS.
  function terrainDepthHardness(row) {
    var depthM = row - SKY_ROWS;
    if (depthM <= TERRAIN_HARD_START) return 1;
    var span = TERRAIN_HARD_FULL - TERRAIN_HARD_START;
    var f = span > 0 ? (depthM - TERRAIN_HARD_START) / span : 1;
    if (f > 1) f = 1;
    return 1 + f * (TERRAIN_HARD_MAX - 1);
  }
  function drillHitTime(row, type) {
    // Seconds for one drill hit (removes 1 HP). Higher drill tiers drill
    // faster per hit via DRILL_SPEED (see the constants block). Dirt/stone
    // ALSO get tougher with depth (terrainDepthHardness) so an under-tiered
    // drill feels the descent; ore hit times are unchanged. Callers pass the
    // target row + type; a bare call (no args) returns the base surface time.
    var L = upgrades.drillLevel || 1;
    if (L < 1) L = 1;
    if (L >= DRILL_SPEED.length) L = DRILL_SPEED.length - 1;
    var t = DRILL_TIME / DRILL_SPEED[L];
    if (typeof row === 'number' && (type === 'dirt' || type === 'stone')) {
      t *= terrainDepthHardness(row);
    }
    return t;
  }

  function fallDamageForImpact(speed) {
    if (speed <= 340) return 0;
    if (speed <= 460) return (speed - 340) * 0.10;
    if (speed <= 560) return 12 + Math.pow((speed - 460) / 100, 1.45) * 42;
    return 90 + Math.pow((speed - 560) / 80, 1.7) * 260;
  }

  // v12.1 — Water breaks the fall. Returns 0..1 — how much a body of water
  // around the rig should cushion a landing impact. A coarse 4x4 coverage
  // grid over the rig's padded AABB is used instead of a raw particle
  // count, so detection is independent of pond particle density and stays
  // robust to the rig ejecting water out of its own silhouette as it
  // plunges (the ring of cells around the hull still reads as covered).
  function playerWaterCushion() {
    if (liquidCount <= 0 || !player) return 0;
    var pad = 9;
    var x0 = player.x - pad, y0 = player.y - pad;
    var regW = PLAYER_W + pad * 2, regH = PLAYER_H + pad * 2;
    var x1 = x0 + regW, y1 = y0 + regH;
    var invCW = 4 / regW, invCH = 4 / regH;        // 4x4 probe grid
    var mask = 0, covered = 0;
    for (var i = 0; i < liquidCount; i++) {
      if (liquidType[i] !== 0) continue;           // water only — not oil
      var lx = liquidX[i];
      if (lx < x0 || lx > x1) continue;
      var ly = liquidY[i];
      if (ly < y0 || ly > y1) continue;
      var fc = (lx - x0) * invCW;
      var fr = (ly - y0) * invCH;
      var col = fc >= 4 ? 3 : fc | 0;
      var row = fr >= 4 ? 3 : fr | 0;
      var bit = 1 << (row * 4 + col);
      if (!(mask & bit)) {
        mask |= bit;
        if (++covered >= 10) return 1;             // cushion already saturated
      }
    }
    // <=4 covered cells = a few stray splash droplets (no cushion); >=10 =
    // a real body of water (full cushion). Linear ramp between.
    if (covered <= 4) return 0;
    if (covered >= 10) return 1;
    return (covered - 4) / 6;
  }

  // Sample sixteen patches just outside the hull: four along each face.
  // The collider evacuates the interior, so an interior particle count
  // would incorrectly make an immersed rig dry. Each patch needs actual
  // liquid volume, not a single droplet, and contributes at most its area.
  // Use the shared particle mirror on both GPU and CPU paths. Scanning
  // every update also catches poured water and flooded shafts immediately.
  var rigWaterN = new Float32Array(36);
  var rigWaterVX = new Float32Array(36), rigWaterVY = new Float32Array(36);
  var rigWaterSample = { wet: 0, buoy: 0, vx: 0, vy: 0 };
  function playerWaterSample() {
    var sample = rigWaterSample;
    sample.wet = sample.buoy = sample.vx = sample.vy = 0;
    if (!player || !liquidCount) return sample;
    rigWaterN.fill(0); rigWaterVX.fill(0); rigWaterVY.fill(0);
    var cw = PLAYER_W / 4, ch = PLAYER_H / 4;
    var x0 = player.x - cw, y0 = player.y - ch;
    var x1 = x0 + cw * 6, y1 = y0 + ch * 6;
    for (var i = 0; i < liquidCount; i++) {
      if (liquidType[i] !== 0) continue;
      var x = liquidX[i], y = liquidY[i];
      if (x < x0 || x >= x1 || y < y0 || y >= y1) continue;
      var col = Math.floor((x - x0) / cw), row = Math.floor((y - y0) / ch);
      var side = col === 0 || col === 5, end = row === 0 || row === 5;
      if (side === end) continue; // skip the hull interior and the four corners
      var bin = row * 6 + col;
      rigWaterN[bin]++;
      rigWaterVX[bin] += liquidVX[i]; rigWaterVY[bin] += liquidVY[i];
    }
    var spacing = LIQUID_CELL * LIQUID_PDELTA;
    var particleArea = spacing * spacing / (cw * ch);
    var coverage = 0, lift = 0, vx = 0, vy = 0;
    for (var b = 0; b < 36; b++) {
      var n = rigWaterN[b];
      if (!n) continue;
      // Sparse spray is air. Ramp to full coverage at ordinary pool density
      // so compression cannot turn a narrow stream into full immersion.
      var wet = Math.max(0, Math.min(1, (n * particleArea - 0.12) / 0.53));
      wet = wet * wet * (3 - 2 * wet);
      // The mirror stores pixels per liquid second. Compare both sides
      // of the moving boundary in pixels per game second, as for residents.
      var scale = LIQUID_TIMESCALE / n;
      var flowX = rigWaterVX[b] * scale, flowY = rigWaterVY[b] * scale;
      coverage += wet; vx += flowX * wet; vy += flowY * wet;
      if (b % 6 === 0 || b % 6 === 5) {
        // Hydrostatic lift requires supported water. Fade it out as the
        // local water falls; a free stream is not a standing water column.
        var falling = Math.max(0, Math.min(1, (flowY - 60) / 180));
        lift += wet * (1 - falling * falling * (3 - 2 * falling));
      }
    }
    sample.wet = coverage / 16;
    sample.buoy = lift / 8;
    if (coverage > 0) { sample.vx = vx / coverage; sample.vy = vy / coverage; }
    return sample;
  }

  function applyPlayerWater(dt, gravity) {
    var water = playerWaterSample();
    player.waterFrac = water.wet;
    player.waterFlowVx = water.vx; player.waterFlowVy = water.vy;
    if (water.wet <= 0) return;
    player.vy -= gravity * WATER_RIG_BUOY * water.buoy * dt;
    var rx = player.vx - water.vx, ry = player.vy - water.vy;
    // Exact drag-only decay for dv/dt = -k |v| v. It cannot overshoot the
    // flow or reverse relative velocity, even at the largest frame step.
    var decay = 1 / (1 + WATER_RIG_DRAG / 400 * water.wet * Math.hypot(rx, ry) * dt);
    player.vx = water.vx + rx * decay;
    player.vy = water.vy + ry * decay;
  }

  // Fuel home. Prefer retracing open workings to pricing an imaginary
  // shortcut through an uncut wall. Only try an excavation if the rig is
  // boxed in. Infinity means we couldn't verify a route with this rig.
  var _ftsValue = 0, _ftsDig = false, _ftsTime = -1e9, _ftsPlayer = null;
  var _ftsX = 0, _ftsY = 0;
  var ftsHeapF = [], ftsHeapId = [];
  var ftsScores = null, ftsVisits = null, ftsEpoch = 0;

  function getFuelToSurface() {
    var now = performance.now();
    if (now - _ftsTime > 200 || player !== _ftsPlayer ||
        Math.abs(player.x - _ftsX) + Math.abs(player.y - _ftsY) > 3 * TILE) {
      _ftsTime = now; _ftsPlayer = player; _ftsX = player.x; _ftsY = player.y;
      // Launch, braking, small steering corrections and imperfect approaches.
      var fuel = computeFuelToSurface();
      _ftsValue = fuel > 0 ? fuel * 1.15 + 0.6 : 0;
    }
    return _ftsValue;
  }

  function fuelHomeReading() {
    var trip = getFuelToSurface();
    // Count automatic reserves once. The notch represents how much must
    // remain in the *current* tank, so it lines up with the visible bar.
    var needed = Math.max(0, trip - reserveFuel * Math.min(maxFuel, RESERVE_FUEL_REFILL));
    var unknown = !isFinite(trip);
    var margin = Math.max(3, Math.min(8, maxFuel * 0.08));
    return { needed:needed, unknown:unknown, digging:_ftsDig,
      percent:unknown ? null : Math.ceil(100 * needed / maxFuel),
      low:needed > 0 && player.fuel <= needed + margin,
      shortfall:player.fuel < needed };
  }

  function computeFuelToSurface() {
    _ftsDig = false;
    if (!player) return 0;
    var flyBurn = FUEL_DRAIN + DRILL_FUEL * 0.5;
    var rise = TILE * flyBurn / getUndergroundClimbSpeed();
    var drive = TILE * FUEL_DRAIN / 200; // ground cap in update()
    var glide = Math.max(drive, TILE * flyBurn / flyTune.speed);
    var pad = pumpPadRect(), x = player.x + PLAYER_W / 2;
    var prow = Math.floor((player.y + PLAYER_H / 2) / TILE);
    var pcol = Math.floor(x / TILE);

    function distance(px) {
      return Math.max(0, pad.x - px, px - (pad.x + pad.w)) / TILE;
    }
    // Charge the final trip from the shaft mouth to the depot. A broken
    // surface costs flight fuel over each gap. Falling from the sky is free.
    function overland(px) {
      var cost = distance(px) * drive;
      var to = Math.floor((pad.x + pad.w / 2) / TILE);
      var from = Math.max(0, Math.min(COLS - 1, Math.floor(px / TILE)));
      var dir = from < to ? 1 : -1;
      for (var c = from; c !== to; c += dir)
        if (!tileAt(DECK_ROW, c)) cost += glide - drive;
      return cost;
    }
    if (prow < SKY_ROWS) return overland(x);
    if (pcol < 0 || pcol >= COLS || prow >= TOTAL_ROWS) return Infinity;
    var open = search(false);
    if (isFinite(open)) return open;
    var cut = search(true);
    _ftsDig = isFinite(cut);
    return cut;

    function search(canCut) {
      var heapF = ftsHeapF, heapId = ftsHeapId;
      heapF.length = heapId.length = 0;
      var cells = COLS * TOTAL_ROWS;
      if (!ftsScores || ftsScores.length !== cells) {
        ftsScores = new Float64Array(cells); ftsVisits = new Int32Array(cells); ftsEpoch = 0;
      }
      // Positive stamp: discovered this search. Negative: already closed.
      // No full-map clear or Map/Set allocation on the HUD's 200 ms refresh.
      if (++ftsEpoch >= 2147483647) { ftsVisits.fill(0); ftsEpoch = 1; }
      var epoch = ftsEpoch, visits = ftsVisits, gScore = ftsScores;
      function heapPush(f, id) {
        var i = heapF.length;
        heapF.push(f); heapId.push(id);
        while (i > 0) {
          var p = (i - 1) >> 1;
          if (heapF[p] <= heapF[i]) break;
          var tf = heapF[p]; heapF[p] = heapF[i]; heapF[i] = tf;
          var ti = heapId[p]; heapId[p] = heapId[i]; heapId[i] = ti;
          i = p;
        }
      }
      function heapPopId() {
        var topId = heapId[0];
        var lf = heapF.pop(), li = heapId.pop();
        if (heapF.length > 0) {
          heapF[0] = lf; heapId[0] = li;
          var i = 0, n = heapF.length;
          for (;;) {
            var l = i * 2 + 1, r = l + 1, s = i;
            if (l < n && heapF[l] < heapF[s]) s = l;
            if (r < n && heapF[r] < heapF[s]) s = r;
            if (s === i) break;
            var tf = heapF[s]; heapF[s] = heapF[i]; heapF[i] = tf;
            var ti = heapId[s]; heapId[s] = heapId[i]; heapId[i] = ti;
            i = s;
          }
        }
        return topId;
      }

      var startId = prow * COLS + pcol;
      visits[startId] = epoch; gScore[startId] = 0;
      heapPush(0, startId);
      var explored = 0, MAX_EXPLORE = 12000;
      var DR = [-1, 1, 0, 0], DC = [0, 0, -1, 1];
      var drill = canCut ? drillModel(upgrades.drillLevel) : null;
      while (heapF.length > 0) {
        var id = heapPopId();
        if (visits[id] === -epoch) continue;
        visits[id] = -epoch;
        var row = (id / COLS) | 0;
        var col = id - row * COLS;
        var g = gScore[id];
        if (row < SKY_ROWS) return g + overland((col + 0.5) * TILE);
        if (++explored > MAX_EXPLORE) break;
        var supported = !!tileAt(row + 1, col);
        for (var d = 0; d < 4; d++) {
          var nr = row + DR[d], nc = col + DC[d];
          if (nc < 0 || nc >= COLS || nr >= TOTAL_ROWS) continue;
          var nid = nr * COLS + nc;
          if (visits[nid] === -epoch) continue;
          var t = tileAt(nr, nc);
          // Descents cost only a small brake allowance. Credit actual
          // grounded travel where the floor supports the tracks.
          var stepCost = d === 0 ? rise : d === 1 ? 0.02 : supported ? drive : glide;
          if (t) {
            // Side and downward cuts need the tracks planted, a roof cut
            // needs the roof bit. Avoid relying on room for a chain of ore.
            if (!canCut || (d === 0 ? !upgrades.vertLevel : !supported) ||
                (t.type !== 'dirt' && t.type !== 'stone') || drillBlockReason(t, nr)) continue;
            var bite = t.hp * drillHitTime(nr, t.type) / rainDrillSpeed(nr, nc) * drill.fuel * (FUEL_DRAIN + DRILL_FUEL);
            stepCost = Math.max(stepCost, bite + drill.travel * (d === 0 ? flyBurn : FUEL_DRAIN));
          }
          var ng = g + stepCost;
          if (visits[nid] !== epoch || ng < gScore[nid]) {
            visits[nid] = epoch; gScore[nid] = ng;
            var px = (nc + 0.5) * TILE;
            var estimate = nr < SKY_ROWS ? overland(px) :
              (nr - SKY_ROWS + 1) * rise + distance(px) * drive;
            heapPush(ng + estimate, nid);
          }
        }
      }
      return Infinity;
    }
  }

  /* ---- Resize ---- */
  // We render the canvas at native device pixels (sharp HUD + shop text).
  // The game world is drawn through a worldScale transform so tiles stay
  // an appropriate size on screen regardless of viewport width.
  var dpr = 1;
  var worldScale = 2;          // CSS-pixel scale for game-world rendering

  // Zoom toggle: two presets — a less-zoomed default and a closer inspection
  // option. Persists across reloads via localStorage.
  var zoomMode = 'out';        // 'in' or 'out'
  try {
    var saved = localStorage.getItem('sluice.zoom');
    if (saved === 'in' || saved === 'out') zoomMode = saved;
  } catch (e) { /* private mode etc — ignore */ }

  // Tile-count targets for each zoom preset. Smaller = more zoomed in.
  // v24.50 — out (the default) 30→20 so the world plays ~1.5× bigger out of the
  // box. Changing the VALUE (not the default mode) means a saved 'out' preference
  // also renders bigger. 'out' had been widened to 30 for sky inspection; the
  // closer 'in' (14) toggle is still there if you want to lean in further.
  var ZOOM_TILES = { in: 14, out: 30 };   // out: owner wants the WIDE view back (reverted v24.50's 30->20 "bigger play"); wider view also renders water crisper

  // worldScale animates smoothly toward targetWorldScale when the user
  // toggles zoom. resize() snaps both immediately (no animation on layout
  // changes — only on user-initiated zoom toggles).
  var targetWorldScale = 2;

  // Compute the ideal worldScale for the current viewport + zoom mode.
  // Pure function — does not mutate state.
  function computeTargetWorldScale(mode) {
    mode = mode || zoomMode;
    var TARGET_TILES_ACROSS = ZOOM_TILES[mode] || ZOOM_TILES.out;
    var idealScale = (viewW / (TARGET_TILES_ACROSS * TILE));
    var floor = isMobile && mode === 'in' ? 1.55 : 1.2;
    return Math.max(floor, Math.min(idealScale, 4.5));
  }

  // Zoom transition is animated by tweening from a captured "from" scale
  // to the current targetWorldScale over a fixed duration with an ease-in-
  // out cubic. The exponential lerp it replaces felt punchy-then-slow; a
  // duration-based ease has gentle start AND gentle end, which reads as
  // smoother to the eye even at the same overall speed.
  var zoomFromScale = 2;
  var zoomElapsed = 0;
  var zoomDuration = 0.55;     // seconds for a full zoom transition

  function setZoomMode(mode) {
    if (mode !== 'in' && mode !== 'out') return;
    if (mode === zoomMode) return;
    zoomMode = mode;
    try { localStorage.setItem('sluice.zoom', mode); } catch (e) {}
    // Capture the current scale as the start of a fresh tween, then update
    // the target. This makes mid-transition toggles feel right too —
    // they ease from wherever we currently are.
    zoomFromScale = worldScale;
    zoomElapsed = 0;
    targetWorldScale = computeTargetWorldScale();
  }
  function toggleZoom() {
    setZoomMode(zoomMode === 'in' ? 'out' : 'in');
  }

  // ease-in-out cubic — smooth start, smooth end, no overshoot
  function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  function updateZoomLerp(dt) {
    if (worldScale === targetWorldScale) return;
    zoomElapsed += dt;
    var p = Math.min(1, zoomElapsed / zoomDuration);
    var eased = easeInOutCubic(p);
    worldScale = zoomFromScale + (targetWorldScale - zoomFromScale) * eased;
    if (p >= 1) {
      worldScale = targetWorldScale;
      syncTerrainChunkRenderScale();
    }
    screenW = viewW / worldScale;
    screenH = viewH / worldScale;
  }

  function terrainDesiredChunkRenderScale() {
    // Terrain chunks render at TERRAIN_RES_FACTOR x the world scale (ws),
    // rounded to a 0.5 step and clamped. See the Resolution config block.
    var drawScale = Math.max(1, (dpr || 1) * (worldScale || 1));
    var scale = Math.ceil(drawScale * TERRAIN_RES_FACTOR * 2) / 2;
    return Math.max(TERRAIN_CHUNK_RENDER_SCALE_MIN, Math.min(TERRAIN_CHUNK_RENDER_SCALE_MAX, scale));
  }

  function terrainChunkCacheLimit() {
    var scale = TERRAIN_CHUNK_RENDER_SCALE || TERRAIN_CHUNK_RENDER_SCALE_MIN;
    if (scale >= 2.75) return 96;
    if (scale >= 2.25) return 120;
    if (scale >= 1.75) return 150;
    return TERRAIN_CHUNK_CACHE_LIMIT;
  }

  function syncTerrainChunkRenderScale() {
    var nextScale = terrainDesiredChunkRenderScale();
    if (Math.abs(nextScale - TERRAIN_CHUNK_RENDER_SCALE) < 0.01) return;
    TERRAIN_CHUNK_RENDER_SCALE = nextScale;
    // Keep the previous bitmaps visible until each chunk is refreshed at the
    // new scale. Clearing the whole view made zoom/resize rebuild dozens of
    // chunks synchronously during play.
    if (introPhase !== 'done') terrainWarmupFrames = Math.max(terrainWarmupFrames || 0, 2);
    else terrainChunkRebuildBoostFrames = Math.max(terrainChunkRebuildBoostFrames || 0, 3);
  }

  var viewW = 0, viewH = 0;    // canvas size in CSS pixels
  /* ---- Resolution config ---------------------------------------------
   * Every knob that controls how sharp the game looks. See AGENTS.md
   * "Resolution" for the full write-up. The pipeline:
   *   nativeDPR  ->  capped by RES_PIXEL_BUDGET  ->  x RENDER_SCALE_*  =
   *   dpr  ->  canvas backing store. The world then draws at ws =
   *   dpr * worldScale.
   *
   *   RES_PIXEL_BUDGET     hard cap on main-canvas pixels per frame. Below
   *                        this the canvas is native-crisp; once a window
   *                        would exceed it, dpr is scaled down and the
   *                        browser upscales the whole frame (uniform
   *                        softness). Raise for a globally sharper image
   *                        at a straight, proportional GPU cost.
   *   RENDER_SCALE_*       extra global dpr multiplier per platform.
   *                        Below 1.0 trades sharpness for fps (the frame
   *                        renders smaller, then the browser upscales it).
   *                        Mobile 0.55 is aggressive for phone GPUs.
   *   TERRAIN_RES_FACTOR   terrain chunks bake into cached bitmaps at this
   *                        fraction of ws. 1.0 = blocks match the
   *                        foreground sprites; lower = softer blocks but
   *                        smaller/cheaper chunk bitmaps. Feeds
   *                        terrainDesiredChunkRenderScale, then clamped to
   *                        TERRAIN_CHUNK_RENDER_SCALE_MIN/MAX.
   *   SMOKE_RENDER_SCALE_* WebGL smoke canvas as a fraction of its domain.
   *                        Smoke is soft by nature, so it stays low.
   *
   * TUNING HISTORY — the solid-144fps desktop baseline is
   * RENDER_SCALE_DESKTOP 1.0 + TERRAIN_RES_FACTOR 0.62. v13.18 raised
   * TERRAIN_RES_FACTOR 0.62 -> 1.0 (full-res blocks) and that alone
   * cost ~19fps on the surface; v13.23 reverted it. RENDER_SCALE_DESKTOP
   * has only ever shipped at 0.9-1.0 — it was NOT the regression. Two
   * different levers; do not conflate them. Full write-up: AGENTS.md
   * "Resolution".
   * ------------------------------------------------------------------ */
  var RES_PIXEL_BUDGET     = 3000000;   // ~3 MP/frame main-canvas cap
  var RENDER_SCALE_DESKTOP = 1.0;       // global dpr multiplier (desktop)
  var RENDER_SCALE_MOBILE  = 0.55;      // global dpr multiplier (mobile)
  var TERRAIN_RES_FACTOR   = 0.62;      // chunk bitmaps at 0.62x ws — the 144fps state (v13.23, was 1.0 in v13.18-22)
  var SMOKE_RENDER_SCALE_DESKTOP = 0.6; // smoke WebGL canvas px scale
  var SMOKE_RENDER_SCALE_MOBILE  = 0.7;
  var TERRAIN_CHUNK_RENDER_SCALE_MIN = 1.5; // terrain auto-scale floor
  var TERRAIN_CHUNK_RENDER_SCALE_MAX = 3;   // ceiling — caps zoomed-in terrain sharpness
  var TERRAIN_CHUNK_RENDER_SCALE = TERRAIN_CHUNK_RENDER_SCALE_MIN; // live; set by syncTerrainChunkRenderScale
  var resolutionBatchDepth = 0, resolutionBatchPending = false;
  var resizeRepaint = 0;
  function resize() {
    if (resolutionBatchDepth > 0) { resolutionBatchPending = true; return; }
    var wrap = canvas.parentElement;
    // Safari briefly reports a collapsed rectangle during a tab restore or
    // orientation change. Preserve the last complete canvas until layout settles.
    var w = wrap.clientWidth, h = wrap.clientHeight;
    if ((!w || !h) && viewW && viewH) return;
    if (isMobile && (w !== viewW || h !== viewH)) {
      cam.snap = true;
      p3LastHud = 0;
    }
    viewW = w || Math.max(1, window.innerWidth);
    viewH = h || Math.max(1, window.innerHeight);
    // Cap DPR by *total pixel work per frame*, not a fixed value. A flat
    // DPR cap (e.g. 1.5) means iPhone (native DPR 3) renders at 50% of
    // native resolution and looks visibly fuzzy in landscape fullscreen,
    // while desktop at DPR 2 on a 4K monitor still does 8+ MP/frame and
    // tanks fps. Targeting a fixed pixel budget gets us crisp mobile AND
    // capped desktop with one rule.
    //
    //   small viewport (phone)  : viewW*viewH small, full native DPR fits
    //   large viewport (4K)     : DPR scaled down so total stays ~3 MP/frame
    var nativeDpr = Math.max(1, window.devicePixelRatio || 1);
    var cssPixels = Math.max(1, viewW * viewH);
    var maxDpr = Math.sqrt(RES_PIXEL_BUDGET / cssPixels);   // see Resolution config
    // v11.79 — apply the platform render-scale (see RENDER_SCALE_*).
    var renderScale = isMobile ? RENDER_SCALE_MOBILE : RENDER_SCALE_DESKTOP;
    dpr = Math.min(nativeDpr, maxDpr) * renderScale;
    // Small landscapes at 1x otherwise reduce 12px instrument labels to
    // seven backing pixels. Preserve one pixel per CSS pixel within budget.
    if (isMobile && cssPixels <= RES_PIXEL_BUDGET * renderScale * renderScale)
      dpr = Math.max(1, dpr);

    // Render at native device pixels for crispness
    var pixelW = Math.round(viewW * dpr), pixelH = Math.round(viewH * dpr);
    var cleared = canvas.width !== pixelW || canvas.height !== pixelH;
    if (canvas.width !== pixelW) canvas.width = pixelW;
    if (canvas.height !== pixelH) canvas.height = pixelH;
    canvas.style.width = viewW + 'px';
    canvas.style.height = viewH + 'px';
    if (liquidGLCanvas) {
      if (liquidGLCanvas.width !== pixelW) liquidGLCanvas.width = pixelW;
      if (liquidGLCanvas.height !== pixelH) liquidGLCanvas.height = pixelH;
      if (typeof liquidGLPositionDOM === 'function') liquidGLPositionDOM();
    }
    // v23.53: keep the UI top canvas (z6) aligned to the new viewport.
    if (typeof uiTopCanvas !== 'undefined' && uiTopCanvas) {
      if (uiTopCanvas.width !== pixelW) uiTopCanvas.width = pixelW;
      if (uiTopCanvas.height !== pixelH) uiTopCanvas.height = pixelH;
      if (typeof uiTopPositionDOM === 'function') uiTopPositionDOM();
    }
    // v10.83 — keep the DOM-layered smoke canvas aligned to the new viewport.
    if (typeof smokeFluidUpdateDomain === 'function') smokeFluidUpdateDomain();
    if (typeof smokeFluidPositionDOM === 'function') smokeFluidPositionDOM();

    // World scale: snap immediately on layout changes (resize, rotate).
    // Only zoom-mode toggles trigger the smooth animation.
    targetWorldScale = computeTargetWorldScale();
    worldScale = targetWorldScale;

    // screenW/H are the dimensions of the *visible game world* in world pixels
    screenW = viewW / worldScale;
    screenH = viewH / worldScale;
    syncTerrainChunkRenderScale();

    // Leaving a bath entered before a rotation must restore today's
    // outdoor projection, not the dimensions of the previous orientation.
    if (bathSaved) bathSaved = { ws: worldScale, sw: screenW, sh: screenH };

    // D-pad layout uses CSS-pixel coordinates so it stays a comfortable size.
    // Anchored to the BOTTOM-RIGHT — most players drive with their right thumb,
    // so reach is best on that side. The render and touch-zone code both read
    // DPAD_CX/DPAD_CY so flipping the anchor here propagates everywhere.
    // Scale the thumb disc with usable space, including in an ordinary tab.
    // Its outer glow reaches .91 of this radius on each side. Leave the
    // pause, clock and cash row above it and the rail below it clear.
    var rail = consoleHeight(true);
    if (isMobile) {
      DPAD_SIZE = Math.min(viewH < 520 ? 112 : 174,
        Math.max(72, Math.sqrt(viewW * viewH) * .185),
        Math.max(52, (viewH - rail - 65) / 1.82));
    } else {
      DPAD_SIZE = Math.min(170, viewW * 0.26,
        Math.max(56, (viewH - rail - 16) / 1.82));
    }
    DPAD_BTN = DPAD_SIZE * 0.38;
    DPAD_CX = viewW - DPAD_SIZE * 0.9 - (isMobile ? 8 : 0);
    // Anchor the d-pad above the bottom console (toolbar/bays), not the
    // screen edge — otherwise its lower half is hidden behind the bays on
    // mobile. consoleHeight() + an 8 px gap clears it in every orientation.
    DPAD_CY = viewH - rail - DPAD_SIZE * 0.9 - 8;
    // Pause and the journal freeze the world. A backing-store resize erases
    // that still, so paint exactly one new still once the viewport settles.
    if (cleared && isMobile && introPhase === 'done' && (gamePaused || p3Pane) && !resizeRepaint) {
      resizeRepaint = demoActivity.requestFrame(function () {
        resizeRepaint = 0;
        if (mobileLandscapeBlocked || introPhase !== 'done' || !(gamePaused || p3Pane)) return;
        if (lunarActive) drawLunarScene(0);
        else { updateCamera(); render(); }
      });
    }
  }
