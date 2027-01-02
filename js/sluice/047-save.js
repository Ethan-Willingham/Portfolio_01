  // ====== SAVE / PERSISTENCE (v1, persistent-profile model) ======
  // The game persists across sessions: money, upgrades, consumables, cargo,
  // the mutated world grid, economy state (player.market), trade goods, and
  // the day/night clock. Death is no longer a wipe: the rig is recovered at
  // the last docked town, carried cargo is lost, and a capped salvage fee
  // is charged; world and upgrades survive. "New Game" (pause-screen
  // restart button) is the only full wipe.
  //
  // STORAGE: localStorage, two rotating valley slots (sluice.hollow.v5.a / .b)
  // with a monotonic counter; load picks the newest slot that parses. A save
  // is one JSON envelope; the world grid rides inside it as run-length-encoded
  // bytes in base64 (palette of tile types + 'air:<clearedKind>' entries for
  // dug-out cells, with side lists for damage, drill marks and shiny exceptions).
  // Worldgen is NOT seeded (Math.random throughout), so the grid itself is
  // the source of truth; nothing is re-derived from generation on load.
  //
  // WHAT IS NOT SAVED (v1, by design):
  //   - Live sims: liquid particles (ponds re-stream from surfacePonds),
  //     smoke, explosions, combat entities (zones respawn fresh each boot).
  //   - Retired pond-bank and underground glass slimes. Legacy jello tiles
  //     become air on load, and the old live-body field is ignored.
  //     Bathhouse visitors and surface residents persist in their own fields.
  //   - Fog-of-war: lightingInit() re-floods from the sky through the saved
  //     tunnels, so connectivity reveal reconstructs itself exactly.
  //
  // SAVE TRIGGERS: docked-and-dirty poll (saveTick, called from the update
  // loop), a 5-minute background safety save, tab close / hide, and the
  // death-respawn flow. In play the snapshot is prepared over several frames.
  // Hiding the page forces an immediate save.

  var CARRY_YARD = /[?&]carry=1(?:&|$)/.test(window.location.search);
  var SAVE_KEY_A = CARRY_YARD ? 'sluice.carry.v1.a' : 'sluice.hollow.v5.a';
  var SAVE_KEY_B = CARRY_YARD ? 'sluice.carry.v1.b' : 'sluice.hollow.v5.b';
  // Bumped 1 -> 2 on the SINGLE_TOWN relaunch (2026-06-19). The world grid is
  // serialized at WORLD_COLS width and is the source of truth on load (worldgen
  // is not re-run), so a multi-town save (3188 wide) loaded into a single-town
  // world (320 wide) would corrupt out of bounds. A version mismatch is skipped
  // (treated as no save -> fresh world), so this cleanly retires old saves.
  var SAVE_VERSION = 3;
  // Dev lever: ?nosave=1 boots a FRESH world with persistence fully off
  // (no load at boot, no autosaves, no unload save). For testing worldgen
  // changes without wiping or racing the real save slots.
  var SAVE_DISABLED = false;
  try { SAVE_DISABLED = /[?&](?:(?:nosave|casting|blasts|delivery|cascade|softplay|phonetest|patrol)=[12]|drifts=[123])/.test(window.location.search); } catch (e) {}
  var drillBoresDirty = false;
  var saveLastMoney = -1;        // dirtiness signals
  var saveLastCargoN = -1;
  var saveLastDepth = -1;
  var saveLastUpgradeSum = -1;
  var saveLastGardenKey = '';
  var saveLastExhaustKey = '';
  var saveLastPaydirtRevision = -1;
  var saveLastWreckRevision = -1;
  var saveCooldownT = 0;         // min seconds between docked autosaves
  var savePeriodicT = 0;         // background safety-save clock
  var saveCounter = 0;           // monotonic slot counter
  var saveQuotaWarned = false;
  var saveStorageBlocked = false, saveRetryT = 0;
  var lastDockTown = 0;          // town index of the most recent docked save
  // v24.126: player-facing save surfacing. The console 'sys' bay (220) draws
  // a SAVE annunciator lamp from these: a steady info-blue pulse after each
  // successful write, a hard 1 Hz caution blink while writes are failing
  // (UI_STYLE.md sections 4.3 + 6). saveLastWallMs/saveLastOk feed the
  // pause-card status line (saveStatusLine, shown by showPauseOverlay in 020).
  var saveLampT = 0;             // seconds left of the info pulse
  var saveLampFailT = 0;         // seconds left of the caution blink
  var saveLastWallMs = 0;        // Date.now() of the last successful write
  var saveLookT = 0;             // seconds until the next look for a change
  var saveLastOk = true;         // false while the most recent write attempt failed

  function saveUpgradeSum() {
    var s = 0;
    for (var k in upgrades) s += upgrades[k] || 0;
    return s;
  }

  // ---- World grid <-> RLE bytes ----
  // Palette: solid cells key by tile.type; empty cells key by
  // 'air:<clearedKind>' ('air:' = never-solid / worldgen cave).
  // Snapshot which rows can have cleared-air labels. Include inherited and
  // non-enumerable properties, just like the original dictionary lookup.
  function saveClearedRowFlags() {
    var flags = Object.create(null), object = terrainClearedKinds;
    if (!object || (typeof object !== 'object' && typeof object !== 'function')) return null;
    while (object) {
      var names = Object.getOwnPropertyNames(object);
      for (var i = 0; i < names.length; i++) {
        var key = names[i], colon = key.indexOf(':');
        if (colon < 1) continue;
        var r = +key.slice(0, colon), c = +key.slice(colon + 1);
        if (r < 0 || r >= TOTAL_ROWS || c < 0 || c >= WORLD_COLS ||
            r % 1 !== 0 || c % 1 !== 0 || r + ':' + c !== key) continue;
        var descriptor = Object.getOwnPropertyDescriptor(object, key);
        // Getters or coercible objects could change another label mid-save.
        // Keep the original per-cell lookup order for those unusual maps.
        if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, 'value') ||
            (descriptor.value !== null && (typeof descriptor.value === 'object' || typeof descriptor.value === 'function'))) return null;
        flags[r] = true;
      }
      object = Object.getPrototypeOf(object);
    }
    return flags;
  }

  function saveSerializeWorld() {
    var pal = [];
    var palMap = {};
    function palIdx(key) {
      var i = palMap[key];
      if (i === undefined) { i = pal.length; pal.push(key); palMap[key] = i; }
      return i;
    }
    var bytes = [];
    var hpx = [];   // [flatIdx, hp] for tiles drilled but not broken
    var bores = []; // [flatIdx, bore] includes interrupted single-hit soil
    var shx = [];   // flatIdx list for shiny ore tiles
    var run = -1, runLen = 0;
    function flush() {
      if (runLen <= 0) return;
      bytes.push(run);
      var n = runLen;
      while (n >= 128) { bytes.push((n & 127) | 128); n >>= 7; }
      bytes.push(n);
      runLen = 0;
    }
    var clearedRows = saveClearedRowFlags(), emptyAirIdx;
    var flat = 0;
    for (var r = 0; r < TOTAL_ROWS; r++) {
      var row = world[r];
      var clearedRow = !clearedRows || clearedRows[r];
      for (var c = 0; c < WORLD_COLS; c++, flat++) {
        var cell = row ? row[c] : null;
        var idx;
        if (!cell) {
          var kind = clearedRow ? terrainClearedKinds[r + ':' + c] : null;
          if (kind) idx = palIdx('air:' + kind);
          else {
            if (emptyAirIdx === undefined) emptyAirIdx = palIdx('air:');
            idx = emptyAirIdx;
          }
        } else {
          // Typed jello rides the palette as 'jello#<jellyType>' (v24.154) so a
          // patch's colour survives save/load; plain 'jello' = legacy slime.
          idx = palIdx(cell.type === 'jello' && cell.jellyType ? 'jello#' + cell.jellyType : cell.type);
          var def = ORES[cell.type];
          if (def && cell.hp !== def.hp) hpx.push(flat, cell.hp);
          if (cell.shiny) shx.push(flat);
          if (cell.bore) bores.push(flat, cell.bore);
        }
        if (idx === run) { runLen++; }
        else { flush(); run = idx; runLen = 1; }
      }
    }
    flush();
    // bytes -> base64 (chunked so fromCharCode doesn't blow the arg limit)
    var bin = '';
    for (var i = 0; i < bytes.length; i += 8192) {
      bin += String.fromCharCode.apply(null, bytes.slice(i, i + 8192));
    }
    var saved = { rows: TOTAL_ROWS, cols: WORLD_COLS, pal: pal, rle: btoa(bin), hpx: hpx, shx: shx };
    if (bores.length) saved.bores = bores;
    return saved;
  }

  function saveDecodeWorld(w) {
    var bin = atob(w.rle);
    var pal = w.pal;
    var grid = new Array(w.rows);
    var clearedKinds = {};
    var r = 0, c = 0;
    var row = new Array(w.cols);
    var i = 0, len = bin.length;
    while (i < len) {
      var idx = bin.charCodeAt(i++);
      var runLen = 0, shift = 0, b;
      do { b = bin.charCodeAt(i++); runLen |= (b & 127) << shift; shift += 7; } while (b & 128);
      var key = pal[idx];
      var isAir = key.length >= 4 && key.lastIndexOf('air:', 0) === 0;
      var kind = isAir ? key.slice(4) : '';
      for (var n = 0; n < runLen; n++) {
        if (isAir) {
          row[c] = null;
          if (kind) clearedKinds[r + ':' + c] = kind;
        } else if (key === 'jello' || key.lastIndexOf('jello#', 0) === 0) {
          // Retire both plain and typed glass slimes from existing worlds.
          row[c] = null;
        } else {
          row[c] = { type: key, hp: (ORES[key] ? ORES[key].hp : 1), shiny: false };
        }
        c++;
        if (c >= w.cols) { grid[r] = row; r++; c = 0; row = new Array(w.cols); }
      }
    }
    if (c > 0) grid[r] = row;   // ragged tail guard; should not happen
    // hp + shiny exceptions
    var hpx = w.hpx || [];
    for (var h = 0; h < hpx.length; h += 2) {
      var fr = Math.floor(hpx[h] / w.cols), fc = hpx[h] % w.cols;
      if (grid[fr] && grid[fr][fc]) grid[fr][fc].hp = hpx[h + 1];
    }
    var shx = w.shx || [];
    for (var s = 0; s < shx.length; s++) {
      var sr = Math.floor(shx[s] / w.cols), sc = shx[s] % w.cols;
      if (grid[sr] && grid[sr][sc]) grid[sr][sc].shiny = true;
    }
    var bores = w.bores;
    if (Array.isArray(bores)) for (var iB = 0; iB + 1 < bores.length; iB += 2) {
      var id = bores[iB], bore = bores[iB + 1];
      if (!Number.isInteger(id) || id < 0 || id >= w.rows * w.cols || !validDrillBore(bore)) continue;
      var br = grid[Math.floor(id / w.cols)], cell = br && br[id % w.cols];
      if (cell && ORES[cell.type]) cell.bore = bore;
    }
    return { grid: grid, clearedKinds: clearedKinds };
  }

  // ---- Envelope build / write / read ----
  // The valley simulation is parked for the entire lunar visit. Encode
  // that grid once, while still writing fresh cuts, crew and profile data.
  function saveValleyGrid() {
    if (!lunarActive) return saveSerializeWorld();
    var parked=lunar.parkedGrid;
    if (!parked || parked.source!==world) {
      parked=lunar.parkedGrid={source:world, encoded:saveSerializeWorld()};
    }
    return parked.encoded;
  }

  function saveBuild(grid) {
    var env = {
      v: SAVE_VERSION,
      n: ++saveCounter,
      profile: {
        money: money,
        upgrades: upgrades,
        teleporters: teleporters,
        balloons: balloons,
        bombsSmall: bombsSmall,
        bombsLarge: bombsLarge,
        reserveFuel: reserveFuel,
        oilGallons: oilGallons,
        depthRecord: depthRecord,
        timeOfDay: timeOfDay,
        moonPhase: moonPhase,
        lastDockTown: lastDockTown,
        // Great Seam + Mineral Ledger (295): additive v1 fields; old saves
        // simply lack them and saveApply falls back to the fresh defaults.
        ledgerData: ledgerData,
        seamComplete: seamComplete,
        tutorialDone: tutorialDone,   // onboarding radio (057): additive, old saves lack it
        rigExhaust: rigExhaustSave(), // cosmetic ownership and equipped look, additive
      },
      player: {
        x: player.x, y: player.y,
        fuel: player.fuel, hull: player.hull,
        market: player.market || null,
        tradeGoods: player.tradeGoods || {},
      },
      cargo: cargo,
      wrecks: saveMinerWrecks(),
      // Hiding the tab during the rupture pays the fee before this snapshot.
      // Finish the trip to town on load without charging for a second death.
      paidRecovery: gameOver && applyDeathPenalty._done ? true : undefined,
      paydirt: paydirtSave(),
      ponds: surfacePonds.map(function (p) { return { cL: p.cL, cR: p.cR, d: p.d || 1, rainFed: p.rainFed === true, filled: false }; }),   // v24.148 — d = lake depth
      rain: rainSave(),
      pondStyle: worldPondStyle,   // v27.4: the Options pond style this world was built with (old saves: regular)
      world: grid || saveValleyGrid(),
      valley: typeof valleySave==='function' ? valleySave() : undefined,
      watershed: typeof watershedSave === 'function' ? watershedSave() : null,
      breeze: p4WindSave(),
      hollows: typeof hollowsSave === 'function' ? hollowsSave() : null,
      moon: lunarSave(),
      patrol: typeof watchSave === 'function' ? watchSave() : null,
      creek: typeof p3Save === 'function' ? p3Save() : null,
      bathhouse: bathServiceSave(),
      skySlimes: skySlimeSave(),
      surfaceSlimes: surfaceSlimeSave(),
      siphon: siphonSave(),
      mineralLiquids: mineralLiquidSave(),
      casting: castSave(),
    };
    if (typeof devKit !== 'undefined' && devKit) devSaveRig(env);
    return env;
  }

  function saveReady(reason) {
    if (SAVE_DISABLED) return false;
    if (typeof gamePhysicsBlocked !== 'undefined' && gamePhysicsBlocked) return false;
    // An embedded browser can throw a SecurityError even on a read of
    // window.localStorage. Keep this session playable without persistence.
    return !(saveStorageBlocked || (saveRetryT > 0 && reason === 'dock'));
  }
  // What the last save held, so the next one waits for something to change.
  function saveMarks() {
    return { money: money, cargo: cargo.length, depth: depthRecord, upgrades: saveUpgradeSum(), garden: saveGardenKey(),
      exhaust: JSON.stringify(rigExhaustSave()), paydirt: paydirt.revision, wrecks: wreckRevision };
  }
  function saveWrite(blob, marks, reason, ms) {
    if (typeof localStorage === 'undefined' || !localStorage) throw new Error('Storage unavailable');
    var key = (saveCounter % 2 === 0) ? SAVE_KEY_B : SAVE_KEY_A;
    creekWrite(key,blob);
    try { if (!CARRY_YARD) localStorage.setItem('sluice.valley.started','1'); } catch (_) {}
    drillBoresDirty = false;
    saveLastMoney = marks.money;
    saveLastCargoN = marks.cargo;
    saveLastDepth = marks.depth;
    saveLastUpgradeSum = marks.upgrades;
    saveLastGardenKey = marks.garden;
    saveLastExhaustKey = marks.exhaust;
    saveLastPaydirtRevision = marks.paydirt;
    saveLastWreckRevision = marks.wrecks;
    saveCooldownT = 10;
    savePeriodicT = 0;
    saveLampT = 3.0;          // console SAVE lamp: one steady info pulse
    saveLampFailT = 0;
    saveLastOk = true; saveRetryT = 0;
    saveLastWallMs = Date.now();
    if (typeof console !== 'undefined' && console.log) {
      console.log('save: wrote ' + key + ' (' + Math.round(blob.length / 1024) + 'KB, ' + (Math.round(ms * 10) / 10) + 'ms, ' + (reason || 'manual') + ')');
    }
  }
  function saveFailed(e) {
    if (e.name === 'SecurityError') saveStorageBlocked = true;
    // A denied write must not re-encode the whole valley on every frame.
    saveRetryT = 30; savePeriodicT = 0;
    saveLampFailT = 8;        // console SAVE lamp: caution blink on every failed write
    saveLampT = 0;
    saveLastOk = false;
    if (!saveQuotaWarned) {
      saveQuotaWarned = true;
      try { console.warn('save: write failed', e); } catch (_) {}
      try { showMsg('Save failed (storage full?)', true); } catch (_) {}
    }
  }
  // Saves made during play are spread over frames (saveSoon in 049). Leaving
  // the page, and a save asked for by hand, happen here and now.
  function saveNow(reason) {
    if (reason && reason !== 'hide' && reason !== 'manual' && introPhase === 'done' && !gameOver) return saveSoon(reason);
    if (!saveReady(reason)) return false;
    try {
      saveJob = null; saveAgain = '';
      var t0 = (typeof performance !== 'undefined') ? performance.now() : 0;
      // Quitting while dead: apply the death penalty before persisting so a
      // reload cannot dodge it.
      if (gameOver) applyDeathPenalty();
      var blob = JSON.stringify(creekParticles(saveBuild(),creekPack));
      saveWrite(blob, saveMarks(), reason, t0 ? performance.now() - t0 : 0);
      return true;
    } catch (e) {
      saveFailed(e);
      return false;
    }
  }

  function saveLoadEnvelope() {
    if (SAVE_DISABLED) return null;
    try {
      if (typeof localStorage === 'undefined' || !localStorage) throw new Error('Storage unavailable');
    } catch (e) {
      saveStorageBlocked = true;
      return null;
    }
    var best = null;
    var keys = [SAVE_KEY_A, SAVE_KEY_B];
    for (var i = 0; i < keys.length; i++) {
      try {
        var raw = localStorage.getItem(keys[i]);
        if (!raw) continue;
        var env = JSON.parse(raw);
        if (!env || env.v !== SAVE_VERSION || !env.world) continue;
        if (!best || (env.n || 0) > (best.n || 0)) best = creekParticles(env,creekUnpack);
      } catch (e) { /* corrupt slot: the other one may still be fine */ }
    }
    if (!best && !CARRY_YARD && typeof valleyLegacySave==='function') best=valleyLegacySave();
    if (best) saveCounter = best.n || 0;
    return best;
  }

  // At boot, initialize the rig against the decoded mine. In-session
  // restores already have the transient systems and only swap the grid.
  function saveApply(env, startup) {
    if (typeof devKit !== 'undefined' && devKit) devReturnRig();
    var dec = saveDecodeWorld(env.world);
    if (env.world.cols===320 && WORLD_COLS===640 && typeof valleyExpandSave==='function') env=valleyExpandSave(env,dec);
    else if (startup) init(dec.grid);
    else world = dec.grid;
    if (typeof hollowsRestore === 'function') hollowsRestore(env.hollows);
    if (typeof valleyRestore==='function') valleyRestore(env.valley);
    terrainClearedKinds = dec.clearedKinds;
    // Worldgen side-outputs that must match the saved grid, not the fresh one.
    surfacePonds.length = 0;
    var ponds = env.ponds || [];
    for (var i = 0; i < ponds.length; i++) surfacePonds.push({ cL: ponds[i].cL, cR: ponds[i].cR, d: ponds[i].d || 1, rainFed: ponds[i].rainFed === true, filled: false });   // v24.148 — pre-deep saves default d=1
    if (typeof watershedRestore === 'function') watershedRestore(env.watershed);
    p4WindRestore(env.breeze);
    worldPondStyle = POND_STYLES[env.pondStyle] ? env.pondStyle : 'regular';   // v27.4: pre-style saves were regular
    // Profile
    var p = env.profile || {};
    money = p.money || 0;
    if (p.upgrades) upgrades = p.upgrades;
    // Older dev starts used a synthetic tier 12, beyond the Workshop rack.
    if (upgrades.cargoLevel === 12) upgrades.cargoLevel = shop.cargo.length;
    if (upgrades.boosterLevel == null) upgrades.boosterLevel = 1;  // forward-compat
    if (upgrades.diveLevel == null) upgrades.diveLevel = 0;  // pre-v29.10.1 rigs
    if (upgrades.scoopLevel == null) upgrades.scoopLevel = 0;  // Keep the old tank and its contents.
    teleporters = p.teleporters || 0;
    balloons = p.balloons || 0;
    bombsSmall = p.bombsSmall || 0;
    bombsLarge = p.bombsLarge || 0;
    reserveFuel = p.reserveFuel || 0;
    oilGallons = p.oilGallons || 0;
    depthRecord = p.depthRecord || 0;
    if (typeof p.timeOfDay === 'number') timeOfDay = p.timeOfDay;
    if (typeof p.moonPhase === 'number') moonPhase = p.moonPhase;
    lastDockTown = p.lastDockTown || 0;
    // Great Seam + Mineral Ledger (295): safe defaults so pre-seam saves load.
    ledgerData = p.ledgerData || {};
    seamComplete = !!p.seamComplete;
    tutorialDone = !!p.tutorialDone;   // onboarding radio (057): defaults false on old saves
    rigExhaustLoad(p.rigExhaust);
    maxCargo = getMaxCargo();
    maxFuel = getMaxFuel();
    cargo = env.cargo || [];
    paydirtRestore(env.paydirt);
    // Player: position + vitals + persistent sub-objects; movement transients
    // stay at init() defaults.
    var sp = env.player || {};
    if (typeof sp.x === 'number') player.x = sp.x;
    if (typeof sp.y === 'number') player.y = sp.y;
    player.fuel = Math.min(typeof sp.fuel === 'number' ? sp.fuel : maxFuel, maxFuel);
    player.hull = Math.min(typeof sp.hull === 'number' ? sp.hull : getMaxHull(), getMaxHull());
    if (sp.market) player.market = sp.market;
    if (sp.tradeGoods) player.tradeGoods = sp.tradeGoods;
    player.renderX = player.x;
    player.renderY = player.y;
    cam.snap = true;
    // Additive expansion fields preserve older saves and migrate their lots.
    mineralLiquidRestore(env.mineralLiquids);
    castRestore(env.casting);
    rainRestore(env.rain);
    if (env.hollows && !env.hollows.highWater) hollowRaiseSavedPools();
    skySlimeRestore(env.skySlimes);
    if (typeof p3Restore === 'function') p3Restore(env.creek);
    siphonRestore(env.siphon);
    if (siphon.passenger && skySlimes.length >= SKY_SLIME_MAX) skySlimes.length = SKY_SLIME_MAX - 1;
    bathServiceRestore(env.bathhouse);
    bathRecoverLegacyWater(env.bathhouse);
    if (!env.bathhouse) bathRetireGarden(env.garden);
    laySluiceFooting(true);
    // Re-derive world-dependent caches against the swapped grid.
    lightingInit();
    terrainChunkCache = {};
    terrainChunkCount = 0;
    terrainWarmupFrames = 3;
    // Discard retired glass bodies from old saves before restoring residents.
    resetJello();
    surfaceSlimeRestore(env.surfaceSlimes);
    if (typeof watchRestore === 'function') watchRestore(env.patrol);
    lunarRestore(env.moon);
    restoreMinerWrecks(env.wrecks);
    if (env.paidRecovery === true) finishDeathRecovery();
    // Reloads skip the orbit save. Prepare the migrated grid under the loading screen.
    if (lunarActive) saveValleyGrid();
    if (typeof devMode !== 'undefined' && devMode) devFitRig();
    // Baseline the dirtiness signals so we don't immediately re-save.
    drillBoresDirty = false;
    saveLastMoney = money;
    saveLastCargoN = cargo.length;
    saveLastDepth = depthRecord;
    saveLastUpgradeSum = saveUpgradeSum();
    saveLastGardenKey = saveGardenKey();
    saveLastExhaustKey = JSON.stringify(rigExhaustSave());
    saveLastPaydirtRevision = paydirt.revision;
    saveLastWreckRevision = wreckRevision;
  }

  function saveWipe() {
    saveJob = null; saveAgain = '';
    minerWrecks.length = 0;
    lunarReset();
    if (!SAVE_DISABLED) try {
      localStorage.removeItem(SAVE_KEY_A);
      localStorage.removeItem(SAVE_KEY_B);
      if (!CARRY_YARD) localStorage.setItem('sluice.valley.started','1');
    } catch (e) {}
    saveCounter = 0;
    drillBoresDirty = false;
    saveLastMoney = -1;
    // New Game also starts a fresh ledger + a fresh seam (295). Without this
    // the in-memory seamComplete from the wiped save would lock the freshly
    // generated chamber out of its one-time extraction.
    ledgerData = {};
    seamComplete = false;
    tutorialDone = false;   // onboarding radio (057): a fresh run gets the radio again
    seamExtractTiles = null;
    seamCreditsOn = false;
    ledgerOpen = false;
    rigExhaustReset();
    paydirtReset();
    saveLastPaydirtRevision = -1;
  }

  // ---- Death -> respawn (replaces the old init() wipe) ----
  // The cargo and loose earth are at risk on every trip. Cash on deposit
  // has a fixed maximum exposure so saving for late equipment stays viable.
  var SALVAGE_FEE_CAP = 250;
  function salvageFee(balance) {
    return Math.min(SALVAGE_FEE_CAP, Math.floor(Math.max(0, balance) * 0.10));
  }
  function applyDeathPenalty() {
    if (applyDeathPenalty._done) return;   // once per death
    applyDeathPenalty._done = true;
    cargo = [];
    paydirtLoseHeld();
    var fee = salvageFee(money);
    money -= fee;
    applyDeathPenalty._fee = fee;
  }

  function finishDeathRecovery() {
    applyDeathPenalty._done = false;
    applyDeathPenalty._fee = 0;
    respawnAtTown(lastDockTown);
    if (typeof watchStandDown === 'function') watchStandDown();
  }

  function respawnFromDeath() {
    applyDeathPenalty();
    var fee = applyDeathPenalty._fee || 0;
    finishDeathRecovery();
    saveNow('death');
    showMsg(fee > 0 ? 'Back in town. Recovery cost $' + fee : 'Back in town');
  }

  // In-run R-key bailout: same costs as death (lost cargo and a capped fee) so
  // it cannot be used as a free teleporter, but it un-sticks a trapped rig.
  function bailoutToTown() {
    cargo = [];
    paydirtLoseHeld();
    var fee = salvageFee(money);
    money -= fee;
    respawnAtTown(lastDockTown);
    saveNow('bailout');
    showMsg(fee > 0 ? 'Recovered at town. Salvage fee: $' + fee : 'Recovered at town');
  }

  // Shared by death respawn and the in-run R-key bailout. Moves the rig to
  // the town's station deck, refills vitals, clears combat/death transients.
  // The world is NOT touched.
  function respawnAtTown(ti) {
    if (ti == null || ti < 0) ti = 0;
    player.x = (townStationCol(ti) + 4) * TILE + TILE / 2 - PLAYER_W / 2;
    player.y = DECK_ROW * TILE - PLAYER_H;
    player.vx = 0; player.vy = 0;
    resetLandingFeedback();
    player.squash = 0;
    player.jelloImpactVy = 0;   // a fatal slam's banked trampoline rebound must not survive the respawn
    player.fuel = getMaxFuel();
    player.hull = getMaxHull();
    player.thrustSpool = 0;
    resetFlightBank();
    player.drillGlideT = 0;
    player.drillGlideDir = null;
    player.drillCooldownT = 0;
    player.renderX = player.x;
    player.renderY = player.y;
    drilling = null;
    gameOver = false;
    deathInfo = null;
    deathPhaseT = 0;
    restartConfirmT = 0;
    explosions = [];
    liveBombs = [];
    damageFlashT = 0;
    roverMode = null;
    teleportFx = null;
    floaters = [];
    miningReset();
    cam.snap = true;
    prepareRecoveryScene();
  }

  // ---- Autosave poll (called once per frame from the update loop) ----
  function saveGardenKey() {
    return (typeof carryChange==='number'?carryChange:0) + '/' + castRig.charge + '/' + castMelt.revision + '/' + castLost + '/' + siphon.tank.join(',') + '/' + (siphon.passenger ? siphon.passenger.id : 0) + '/' + skySlimes.length + '/' + (typeof jelloBodies==='undefined'?0:jelloBodies.length) + '/' +
      bathGuests.map(function (g) { return g.s.id + ':' + g.st + ':' + Math.floor(g.soak / 4); }).join(',') + '/' + bathServed + '/' +
      forgeStock.coal + ',' + forgeStock.iron + ',' + forgeStock.flint + ',' + forgeStock.steel + '/' +
      hearthJob.stage + ':' + hearthJob.hits + '/' + Math.floor(hearthBeds.boiler.fuelSeconds / 8) + ':' + Math.floor(hearthBeds.forge.fuelSeconds / 8);
  }
  function saveTick(dt) {
    // Lamp timers decay before the gameOver early-return so the annunciator
    // still settles on the death screen.
    if (saveLampT > 0) { saveLampT -= dt; if (saveLampT < 0) saveLampT = 0; }
    if (saveLampFailT > 0) { saveLampFailT -= dt; if (saveLampFailT < 0) saveLampFailT = 0; }
    if (saveCooldownT > 0) saveCooldownT -= dt;
    savePeriodicT += dt;
    if (saveRetryT > 0) saveRetryT -= dt;
    if (saveStorageBlocked || SAVE_DISABLED) return;
    if (gameOver || gameWon) return;
    // Look for a change only when a save could follow, four times a second. The
    // comparison writes a page of text, too much to throw away on every frame.
    var ti = player.onGround && saveCooldownT <= 0 && typeof playerTownIndex === 'function' ? playerTownIndex() : -1;
    if (saveJob || (ti < 0 && savePeriodicT <= 300) || (saveLookT -= dt) > 0) return;
    saveLookT = 0.25;
    var dirty = drillBoresDirty || wreckRevision !== saveLastWreckRevision || (money !== saveLastMoney) ||
                (cargo.length !== saveLastCargoN) ||
                (depthRecord !== saveLastDepth) ||
                (saveUpgradeSum() !== saveLastUpgradeSum) || (saveGardenKey() !== saveLastGardenKey) ||
                (JSON.stringify(rigExhaustSave()) !== saveLastExhaustKey) ||
                (paydirt.revision !== saveLastPaydirtRevision);
    if (!dirty) return;
    // Docked save: on solid ground inside a town, shortly after anything
    // meaningful changed (a sale, a purchase, a new record).
    if (ti >= 0) { lastDockTown = ti; saveNow('dock'); return; }
    // Background safety save (mid-expedition quit-and-resume).
    saveNow('periodic');
  }

  // Persist on tab close / hide. Synchronous localStorage writes are allowed
  // here, and saveNow applies the death penalty first if the rig is dead.
  try {
    // Mobile Safari may suspend or discard the tab without beforeunload.
    // Save once, irrespective of the order of pagehide and visibilitychange.
    var hiddenSave = false;
    function saveOnHide() {
      if (!hiddenSave && introPhase === 'done' && player) hiddenSave = saveNow('hide');
    }
    window.addEventListener('pagehide', saveOnHide);
    window.addEventListener('pageshow', function () { hiddenSave = false; });
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) saveOnHide();
      else hiddenSave = false;
    });
  } catch (e) {}

  // One-line autosave status for the pause card (lowercase, matching the
  // card's "press resume to begin" voice). Coarse age only: the pause screen
  // stops the loop, so the text is a snapshot, not a ticking clock.
  function saveStatusLine() {
    if (SAVE_DISABLED) return 'autosave off (nosave test boot)';
    if (saveStorageBlocked) return 'Storage blocked. Progress will last only in this tab.';
    if (!saveLastOk) return 'save failing, browser storage may be full';
    if (!saveLastWallMs) return 'autosave on, saves when you dock at a town';
    var s = Math.max(0, Math.round((Date.now() - saveLastWallMs) / 1000));
    var ago = s < 5 ? 'just now'
            : s < 90 ? s + 's ago'
            : s < 5400 ? Math.round(s / 60) + 'm ago'
            : Math.round(s / 3600) + 'h ago';
    return 'autosave on, last saved ' + ago;
  }

  // Dev/bench handle (same spirit as window.gm / window.__sluiceAtlas).
  try {
    window.__sluiceSave = {
      now: function () { return saveNow('manual'); },
      wipe: saveWipe,
      info: function () {
        var a = null, b = null;
        try { a = (localStorage.getItem(SAVE_KEY_A) || '').length; } catch (e) {}
        try { b = (localStorage.getItem(SAVE_KEY_B) || '').length; } catch (e) {}
        return { counter: saveCounter, slotA: a, slotB: b, lastDockTown: lastDockTown,
                 lastSaveMs: saveLastWallMs, lampT: saveLampT, status: saveStatusLine() };
      },
      _test: {
        addMoney: function (n) { money += (n || 1000); return money; },
        getMoney: function () { return money; },
        clearCell: function (r, c) { var t = world[r] && world[r][c]; if (t) { world[r][c] = null; terrainClearedKinds[r + ':' + c] = 'dirt'; } return !!t; },
        cellType: function (r, c) { var t = world[r] && world[r][c]; return t ? t.type : null; },
        playerPos: function () { return { x: player.x, y: player.y, fuel: player.fuel, hull: player.hull }; },
      },
    };
  } catch (e) {}
