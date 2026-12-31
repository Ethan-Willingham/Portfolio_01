  // Lend a complete rig to the current player. Keep the regular inventory
  // with its own wallet, so selling a test load cannot cost the player ore.
  // Terrain, passengers and discoveries still belong to the current mine.
  var devKit = null;
  var devRigSkills = ['echo', 'root', 'sight', 'mend', 'turbine', 'crossed'];

  function devRestock() {
    money = Math.max(999999, money);
    reserveFuel = RESERVE_FUEL_MAX;
    teleporters = Math.max(99, teleporters);
    balloons = Math.max(99, balloons);
    bombsSmall = Math.max(99, bombsSmall);
    bombsLarge = Math.max(99, bombsLarge);
    p3.shells = Math.max(99, p3.shells);
    watch.plates = Math.max(99, watch.plates);
    p3.hold = 0;
    player.hull = getMaxHull();
    player.fuel = maxFuel;
  }

  function devSetTrays(count) {
    if (paydirt.trays === count) return;
    var riding = !bathMode && !lunarActive && playerRestingOnSluice(player.x, player.y);
    paydirt.trays = count;
    // Rebuild from the pending pan on the next wash step, just like a
    // reload. No mineral is rolled again, even when removing a lower tray.
    if (washBed) washRetire(washBed);
    washBed = null;
    if (riding) player.y = player.renderY = sluiceTop() - PLAYER_H;
  }

  function devFitRig() {
    // The URL is read before init constructs the player and the town.
    if (!p3 || devKit) return;
    devKit = {
      cargo: cargo.slice(),
      profile: { upgrades: upgrades, money: money, oilGallons: oilGallons, reserveFuel: reserveFuel,
        teleporters: teleporters, balloons: balloons, bombsSmall: bombsSmall,
        bombsLarge: bombsLarge, rigExhaust: rigExhaustSave() },
      player: { fuel: player.fuel, hull: player.hull },
      creek: { pump: p3.pump, signal: p3.signal, recall: p3.recall, hold: p3.hold,
        oreSales: p3.oreSales, shells: p3.shells, cistern: p3.cistern, oldTown: p3.oldTown },
      tank: { tank: siphon.tank.slice(), selected: siphon.selected },
      capacity: siphon.capacity, trays: paydirt.trays,
      patrol: { guard: watch.guard, plates: watch.plates, seen: watch.seen },
      lodge: { bought: bathHouse.bought, enabled: bathHouse.enabled, blend: bathHouse.blend },
      skills: {}
    };
    upgrades = Object.assign({}, upgrades);
    Object.keys(shop).forEach(function (key) {
      if (!Array.isArray(shop[key]) || (key === 'pump' && !ENABLE_OIL)) return;
      upgrades[key + 'Level'] = shop[key].length;
    });
    maxCargo = getMaxCargo();
    maxFuel = getMaxFuel();
    p3.oldTown = true;
    p3.signal = p3.recall = 1;
    p3.pump = P3_TANK_CAPACITIES.length - 1;
    siphon.capacity = P3_TANK_CAPACITIES[p3.pump];
    // Supply water once on entry. Leave room to scoop and let Dump and
    // Clear liquids empty the tank until the next session.
    if (!siphon.dump && !siphonTotal()) {
      siphon.tank[0] = P3_FIRST_FILL;
      siphon.selected = 0;
    }
    p3.cistern = p3Capacity();
    devSetTrays(5);
    watch.seen = true;
    watch.guard = guardPlans.length;
    RIG_EXHAUST_CATALOG.forEach(function (item) { rigExhaustState.owned[item.id] = true; });
    bathHouse.bought = {};
    bathHouse.enabled = Object.assign({}, bathHouse.enabled);
    Object.keys(bathStones).forEach(function (key) { bathHouse.bought[key] = true; });
    if (valley) {
      devRigSkills.forEach(function (key) {
        devKit.skills[key] = valley.found[key];
        valley.found[key] = true;
      });
      if (!buriedShell.sight) {
        buriedShell.sight = -60;
        buriedShell.quiet = buriedShell.aura = 0;
      }
    }
    devRestock();
  }

  // Both immediate and background saves use the regular loadout. Patch
  // copies only, since parts of the save envelope refer to live objects.
  function devSaveRig(env) {
    var kit = devKit;
    env.cargo = kit.cargo;
    Object.assign(env.profile, kit.profile);
    Object.assign(env.player, kit.player);
    Object.assign(env.creek, kit.creek);
    Object.assign(env.siphon, kit.tank);
    env.paydirt.trays = kit.trays;
    if (env.patrol) Object.assign(env.patrol, kit.patrol);
    if (env.bathhouse.lodge) Object.assign(env.bathhouse.lodge, kit.lodge);
    if (env.valley) env.valley.found = Object.assign({}, env.valley.found, kit.skills);
  }

  function devReturnRig() {
    var kit = devKit;
    if (!kit) return;
    devKit = null;
    var profile = kit.profile;
    upgrades = profile.upgrades;
    maxCargo = getMaxCargo();
    maxFuel = getMaxFuel();
    cargo = kit.cargo;
    oilGallons = profile.oilGallons;
    money = profile.money;
    reserveFuel = profile.reserveFuel;
    teleporters = profile.teleporters;
    balloons = profile.balloons;
    bombsSmall = profile.bombsSmall;
    bombsLarge = profile.bombsLarge;
    Object.assign(player, kit.player);
    rigExhaustLoad(profile.rigExhaust);
    devSetTrays(kit.trays);
    p3Gate = false;
    Object.assign(p3, kit.creek);
    p3Jet.armed = p3Jet.cooling = false;
    p3Jet.pointer = null;
    siphonStop();
    siphon.equipped = false;
    siphon.dump = null;
    siphon.mode = 'suck';
    siphon.capacity = kit.capacity;
    Object.assign(siphon, kit.tank);
    Object.assign(watch, kit.patrol);
    Object.assign(bathHouse, kit.lodge);
    if (valley) {
      Object.assign(valley.found, kit.skills);
      if (!valley.found.sight) buriedShell.sight = 0;
    }
  }
