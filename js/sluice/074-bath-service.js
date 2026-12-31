  /* ---- Bathhouse visitors: sky arrival, admission, a soak, and payment ---- */
  // One visit funds a restock. A pair buys an early rig upgrade.
  // Water and heat are shared by all guests in the tub.
  var BATH_VISIT = { seconds: 18, pay: 35 };
  var BATH_LEGACY_FIRE_SECONDS = 240;
  var BATH_MIN_WATER = 4000, BATH_MAX_WATER = 45000; // legacy queued-fill size, never a tub capacity
  var bathFire = 0, bathHeat = 0, bathWater = 0, bathPour = 0;
  var bathDrainT = 0, bathLostWater = 0, bathWetFloor = [];
  var bathServiceButtons = [];
  var bathGuests = [];
  var bathGuestCap = 2;
  var bathGuestColliders = [];
  var bathFloats = [];
  var bathServed = 0;
  var bathNotice = '', bathNoticeT = 0;
  var bathSupplies = [0, 0, 0, 0, 0]; // liquid recovered when retiring old garden lots
  var bathIntroSeen = false;
  var bathWaterlineCache = null;

  function bathServiceReset() {
    if (typeof bathHouseInit === 'function') bathHouseInit(null);
    bathWaterlineCache = null;
    if (typeof bathArrivalReset === 'function') bathArrivalReset();
    bathTapReset();
    bathToolReset();
    bathThermalReset(); bathSiloReset();
    bathScalePop(); bathSteamPop();
    hearthRoomReset();
    bathGuests.length = 0; bathGuestColliders.length = 0; bathFloats.length = 0; bathSkinFlakes.length = 0;
    bathTransitionSerial++;
    bathMode = false; bathRoomReady = false; bathFading = false; bathSyncCollision();
    if (typeof document !== 'undefined') bathLayerVis(false);
    bathFloorsOwned = [true, false, false, false, false];
    bathFire = 0; bathHeat = 0; bathWater = 0; bathPour = 0;
    bathLostWater = 0; bathDrainT = 0; bathWetFloor = []; bathServiceButtons = [];
    bathServed = 0; bathNotice = ''; bathNoticeT = 0; bathIntroSeen = false;
    bathSupplies = [0, 0, 0, 0, 0];
    banyaX = -1; bathFoundationReady = false; bathHotTub = null; bathDoorT = 0;
    bathCamPin(); bathCamY = -1;
    if (bathFadeEl) bathFadeEl.style.opacity = '0';
  }

  function bathCoalCount() {
    return forgeCount('coal');
  }
  function bathWaterCount() {
    return hearthDevSupplies() ? BATH_MAX_WATER : bathLiquidCount(0);
  }
  function bathTakeWater(n) {
    if (!isFinite(n) || n < 0 || Math.floor(n) !== n) return false;
    if (hearthDevSupplies()) return true;
    if (bathWaterCount() < n) return false;
    bathSiloReserve(0, Math.max(0, n - bathSilos.pending[0]));
    var temp = bathSilos.pending[0] ? bathSilos.pendingHeat[0] / bathSilos.pending[0] : 20;
    bathSilos.pending[0] -= n; bathSilos.pendingHeat[0] = bathSilos.pending[0] * temp;
    return true;
  }
  function bathCanServe() {
    var temperature = bathThermalTemperature();
    return bathWater >= BATH_MIN_WATER && temperature >= 30 && temperature <= 48;
  }
  function bathSetNotice(s) { bathNotice = s; bathNoticeT = 5; }

  function bathBasinCount() {
    var F = BATH_FLOORS[0], tb = F.tubs[0];
    return liquidSampleRect(tb[0] * TILE, (F.fr - F.lip - 1) * TILE,
      (tb[1] + 1) * TILE, (F.fr + F.sink + 1) * TILE)[0];
  }
  function bathWaterline() {
    var F = BATH_FLOORS[0], curve = bathTubCurve(F, F.tubs[0]);
    // Invert the same curved cavity that now collides with the water.
    // This also gives parked/offscreen guests the same buoyancy level.
    var visibleWater = typeof bathArrivalVisibleWater === 'function' ? bathArrivalVisibleWater(bathWater) : bathWater;
    var cached = bathWaterlineCache;
    if (cached && cached.water === visibleWater && cached.x0 === curve.x0 &&
        cached.x1 === curve.x1 && cached.y0 === curve.y0 && cached.depth === curve.D &&
        cached.tightness === BATH_CAT_C) return cached.line;
    var low = curve.y0, high = curve.y0 + curve.D;
    for (var n = 0; n < 10; n++) {
      var line = (low + high) * 0.5, volume = 0;
      for (var x = curve.x0 + 4; x < curve.x1; x += 8) {
        var floorY = curve.y0+curve.depthAt(x)-3;
        volume += Math.max(0, floorY - line) * 8 / 1.5625;
      }
      if (volume > visibleWater) low = line; else high = line;
    }
    var result = (low + high) * 0.5;
    bathWaterlineCache = { water: visibleWater, x0: curve.x0, x1: curve.x1,
      y0: curve.y0, depth: curve.D, tightness: BATH_CAT_C, line: result };
    return result;
  }
  function bathLightStove() {
    if (!bathMode || bathFading || gamePaused) return false;
    return hearthStrike();
  }
  function bathAddWater() {
    if (!bathMode || bathFading || gamePaused || !bathRoomReady) return false;
    bathWater = bathBasinCount();
    var count = Math.floor(bathWaterCount());
    if (count <= 0) {
      bathSetNotice('Scoop water from a lake, then bring it back in your tank.');
      return false;
    }
    if (!bathTakeWater(count)) return false;
    bathPour += count;
    saveNow('bath-water');
    return true;
  }
  function bathFloorAt(x, y) {
    if (x < (BATH_FLOORS[0].c0 - 1) * TILE || x > 55 * TILE || y < BATH_FLOORS[BATH_FLOORS.length - 1].fr * TILE - 5 ||
        y > (BATH_FLOORS[0].fr + 5) * TILE) return 0;
    for (var f = 0; f < BATH_FLOORS.length; f++) {
      var F = BATH_FLOORS[f];
      if (x < F.c0 * TILE || x > (F.c1 + 1) * TILE || y < F.fr * TILE - 5 || y > (F.fr + 5) * TILE) continue;
      var inTub = false;
      for (var t = 0; t < F.tubs.length; t++) {
        var tb = F.tubs[t];
        if (x >= tb[0] * TILE && x <= (tb[1] + 1) * TILE) { inTub = true; break; }
      }
      if (!inTub) return F.fr * TILE;
    }
    return 0;
  }
  function bathFloorLoss(x, y) {
    bathLostWater++;
    if (bathMode && bathWetFloor.length < 28 && bathLostWater % 8 === 0) bathWetFloor.push({ x: x, y: bathFloorAt(x, y), t: 0 });
  }
  function bathDrainFloor(forSave) {
    // Remove spilled particles through the shared CPU/GPU mutation journal.
    // Scan parked water too, so leaving or saving cannot recover a floor spill.
    liquidToolSync();
    for (var i = liquidCount - 1; i >= 0; i--) {
      var x = liquidX[i], y = liquidY[i];
      // Liquid saves round to quarter pixels. Include that destination so
      // a drop just above the drain cannot round onto the floor in the save.
      if (forSave && !bathFloorAt(x, y)) { x = Math.round(x * 4) / 4; y = Math.round(y * 4) / 4; }
      if (bathFloorAt(x, y)) {
        bathFloorLoss(x, y); removeLiquidParticle(i);
      }
    }
    Object.keys(mineralLiquidParked).forEach(function (key) {
      var data = mineralLiquidParked[key];
      for (var i = data.length - 3; i >= 0; i -= 3) {
        if (!bathFloorAt(data[i + 1], data[i + 2])) continue;
        bathFloorLoss(data[i + 1], data[i + 2]);
        var last = data.length - 3;
        data[i] = data[last]; data[i + 1] = data[last + 1]; data[i + 2] = data[last + 2]; data.length -= 3;
      }
      if (!data.length) delete mineralLiquidParked[key];
    });
  }
  function bathSplashWater(g, count) {
    var F = BATH_FLOORS[0], tb = F.tubs[0];
    var used = liquidExtractRect(tb[0] * TILE, (F.fr - F.lip - 1) * TILE,
      (tb[1] + 1) * TILE, (F.fr + F.sink + 1) * TILE, 0, count);
    var dir = g.slot ? 1 : -1;
    var x = (dir > 0 ? tb[1] + 1 : tb[0]) * TILE + dir * 44;
    for (var n = 0; n < used; n++) {
      var px = x + dir * (n % 8) * 1.5, py = F.fr * TILE - 60 - Math.floor(n / 8) * 1.5;
      if (bathMode && addLiquidParticle(0, px, py, dir * (25 + n % 13), -60 - n % 20, 0) >= 0) continue;
      // Offscreen simulation has no live liquid solver. The same water is
      // parked on the floor, where the drain consumes it on the next tick.
      mineralLiquidPark(0, px, F.fr * TILE - 2);
    }
    bathWater = Math.max(0, bathWater - used);
  }
  function bathOperationsTick(dt) {
    // Old fill commands reserved stock for a fixed spout. Keep that water in
    // storage now; only an explicitly opened hose may emit it into the room.
    if (bathPour > 0) { bathSiloQueue(0, bathPour, 20); bathPour = 0; }
    hearthRoomTick(dt);
    var boiler = hearthBeds.boiler;
    bathFire = boiler.power > 0.01 ? boiler.fuelSeconds : 0;
    bathThermalTick(dt);
    bathDrainT -= dt;
    if (bathDrainT <= 0) {
      bathDrainT = 0.15;
      if (bathRoomReady || bathWater > 0) bathDrainFloor();
      bathWater = bathBasinCount();
      bathArmHeat();
    }
    for (var i = bathWetFloor.length - 1; i >= 0; i--) {
      bathWetFloor[i].t += dt;
      if (bathWetFloor[i].t >= 1.3) bathWetFloor.splice(i, 1);
    }
  }

  function bathBeginHop(g, x, y, duration, height, next) {
    g.manual = false;
    g.hop = { x: g.s.x, y: g.s.y, tx: x, ty: y, duration: duration, height: height, t: 0, next: next };
    g.st = 'hop'; g.s.settled = false; g.s._ground = false;
    g.s.squashV = -1.8;
  }
  function bathGuestAccept(s) {
    if (!ENABLE_BATH || !bathsOpenForTrade() || bathGuests.length >= bathGuestCap || s.visit === 'depart') return false;
    if (bathGuests.some(function (g) { return g.s.id === s.id; })) return false;
    var slot = bathGuests.some(function (g) { return g.slot === 0; }) ? 1 : 0;
    var F = BATH_FLOORS[0];
    s.x = (F.c0 + 2) * TILE; s.y = F.fr * TILE - s.r;
    s.vx = 0; s.vy = 0; s.entry = 0; s.wet = 0; s._trail = [];
    s.visit = 'inside';
    var g = { s: s, slot: slot, st: 'arrive', t: 0, paid: false, served: false, soak: 0 };
    bathSkinInit(g);
    bathGuests.push(g);
    if (typeof bathRecordVisit === 'function') bathRecordVisit(g);
    bathBeginHop(g, bathGuestQueueX(slot), F.fr * TILE - s.r, 0.7, 22, 'wait');
    if (!bathIntroSeen) {
      bathIntroSeen = true;
      if (!bathMode) showMsg('A guest is waiting. Press V in town to visit the baths.', false,
        { key: 'bath-arrival', tag: 'BATHHOUSE' });
    }
    return true;
  }
  function bathGuestQueueX(slot) {
    var F = BATH_FLOORS[0], left = (F.c0 + 2.5) * TILE, right = (F.tubs[0][0] - 2) * TILE;
    return left + (right - left) * (slot ? 0.72 : 0.28);
  }
  // The developer helper creates a real surface visitor, never a paying phantom.
  function bathSpawnGuest() {
    if (!bathPickSite()) return null;
    return skySlimeSpawn((banyaDoorX0 + banyaDoorX1) / 2 - TILE * 3, SKY_ROWS * TILE - 360);
  }
  function bathServe(id) {
    if (!ENABLE_BATH || !bathMode || bathFading || gamePaused) return false;
    var g = bathGuests.find(function (guest) { return guest.s.id === id && guest.st === 'wait'; });
    if (!g) return false;
    if (!bathCanServe()) {
      bathSetNotice(bathGuide().text);
      return false;
    }
    return bathStartGuest(g);
  }
  function bathStartGuest(g) {
    if (g.st !== 'wait' || g.paid || bathTool.held === g || gamePaused || bathFading || !bathCanServe()) return false;
    // A waiting visitor chooses the ready bath, including while we mine.
    g.served = true;
    bathBeginHop(g, (BATH_FLOORS[0].tubs[0][0] - 0.1) * TILE,
      (BATH_FLOORS[0].fr - 1) * TILE - g.s.r, 0.65, 52, 'plunge');
    bathNoticeT = 0;
    if (bathMode) sfxPlay('jello-wobble', { gain: .26, rate: 25 / g.s.r });
    saveNow('bath-order');
    return true;
  }
  function bathFinishGuest(g) {
    if (g.paid || g.revisit) return;
    if (typeof bathPersonLeave === 'function') bathPersonLeave(g);
    g.loft = ''; g.paid = true;
    g.s.bathed = true;
    var splash = bathGuests.some(function (other) { return other !== g && !other.paid; }) ?
      Math.max(0, Math.min(65, bathWater - BATH_MIN_WATER)) : 65;
    if (splash) bathSplashWater(g, splash);
    bathServed++;
    p3GrantShell(1,g.s);
    if (typeof watchCrewRemember === 'function') watchCrewRemember(g.s);
    money += BATH_VISIT.pay;
    bathFloats.push({ x: g.s.x, y: g.s.y - 38, t: 0, s: '+$' + BATH_VISIT.pay });
    if (bathMode) sfxPlay('sell-total', { gain: .72, rate: 1.08 });
    if (bathMode && typeof bathHouse !== 'undefined' && bathHouse && bathHouse.hold) {
      g.paid = false; g.revisit = true; g.manual = true; g.st = 'play';
    } else bathBeginHop(g, bathGuestQueueX(g.slot), BATH_FLOORS[0].fr * TILE - g.s.r, 1.1, 112, 'leave');
    saveNow('bath-payment');
  }
  function bathResidentExitClear(x, y, s) {
    // Enclose the newborn's mildly irregular rest skin. Existing residents
    // are tested against their live contour, including sleeping/offscreen ones.
    var radius = typeof s.r === 'number' && isFinite(s.r) ? skySlimeClamp(s.r, 22, 27) : 27;
    radius = radius * 1.01 + 0.1;
    var radius2 = radius * radius;
    for (var row = Math.floor((y - radius) / TILE); row <= Math.floor((y + radius) / TILE); row++) {
      for (var col = Math.floor((x - radius) / TILE); col <= Math.floor((x + radius) / TILE); col++) {
        if (!tileAt(row, col)) continue;
        var tx = skySlimeClamp(x, col * TILE, (col + 1) * TILE);
        var ty = skySlimeClamp(y, row * TILE, (row + 1) * TILE);
        if ((tx - x) * (tx - x) + (ty - y) * (ty - y) < radius2) return false;
      }
    }
    if (player) {
      var rx = skySlimeClamp(x, player.x, player.x + PLAYER_W);
      var ry = skySlimeClamp(y, player.y, player.y + PLAYER_H);
      if ((rx - x) * (rx - x) + (ry - y) * (ry - y) < radius2) return false;
    }
    for (var i = 0; i < skySlimes.length; i++) {
      var rock = skySlimes[i];
      if (Math.hypot(rock.x - x, rock.y - y) < radius + rock.r) return false;
    }
    for (var bi = 0; bi < jelloBodies.length; bi++) {
      var b = jelloBodies[bi];
      if (b.ringN < 3 || x + radius < b.bboxL || x - radius > b.bboxR ||
          y + radius < b.bboxT || y - radius > b.bboxB) continue;
      if (jelloPointInRing(b, x, y)) return false;
      var q = jelloNearestOnRing(b, x, y);
      if ((q.x - x) * (q.x - x) + (q.y - y) * (q.y - y) < radius2) return false;
    }
    return true;
  }
  function bathReleaseGuest(g) {
    if (!bathPickSite()) return false;
    var s = g.s;
    if (ENABLE_JELLO && s.bathed) {
      var exitX = (banyaDoorX0 + banyaDoorX1) / 2, exitY = SKY_ROWS * TILE - 38;
      // If the doorstep is occupied, try the upper windows, then the sides.
      // Keep the resident inside if every launch path is obstructed.
      var door=exitX, spots=[[0,0],[0,77],[62,77],[-62,77],[0,145],[122,35],[-122,35]];
      for(var k=0;k<spots.length;k++){
        exitX=door+spots[k][0]; exitY=SKY_ROWS*TILE-38-spots[k][1];
        if(bathResidentExitClear(exitX,exitY,s))break;
      }
      if(k===spots.length)return false;
      // A full solver keeps the paid guest indoors until there is room.
      // Retrying cannot duplicate the payment or discard their identity.
      var resident = surfaceSlimeBuild(exitX, exitY, s);
      if (!resident) return false;
      // The first resident can leave before the solver has ever ticked.
      // Encode launch history with the upcoming substep, not its stale boot value.
      jelloLaunchBody(resident, (g.slot?-1:1)*(k?118:80), -110, { h: JELLO_H * jelloImpulseScale() });
      return true;
    }
    if (skySlimes.length >= SKY_SLIME_MAX) return false;
    s.x = (banyaDoorX0 + banyaDoorX1) / 2;
    s.y = SKY_ROWS * TILE - s.r - 2;
    s.vx = 60; s.vy = -130; s.wet = 0; s._wetTarget = 0;
    s.visit = 'depart'; s.visitT = 0; s.hopIn = 0.7;
    s.departX = s.x; s.departDir = s.x < COLS * TILE * 0.7 ? 1 : -1;
    s._ground = false; s.settled = false; s._trail = [];
    skySlimes.push(steadyNumbers(s)); // same identity leaves the building, then wanders away
    return true;
  }
  function bathGuestTick(dt) {
    if (!ENABLE_BATH || !bathsOpenForTrade() || !(dt > 0) || gameOver || gameWon || gamePaused) return;
    dt = Math.min(dt, 0.1);
    bathOperationsTick(dt);
    bathToolTick(dt);
    bathSkinFlakeTick(dt);
    bathNoticeT = Math.max(0, bathNoticeT - dt);
    bathGuestColliders.length = 0;
    if (bathMode) for (var j = 0; j < bathGuests.length; j++)
      bathGuests[j].oldContour = bathGuestContour(bathGuests[j].s, true);
    if (typeof bathLodgeTick === 'function') bathLodgeTick(dt);
    if (typeof bathPersonTick === 'function') bathPersonTick(dt);
    for (var f = bathFloats.length - 1; f >= 0; f--) {
      bathFloats[f].t += dt;
      if (bathFloats[f].t > 2) bathFloats.splice(f, 1);
    }
    for (var i = bathGuests.length - 1; i >= 0; i--) {
      var g = bathGuests[i], s = g.s, oldX = s.x, oldY = s.y;
      // Reloading the valley outside the lodge also ends a play visit.
      if (g.revisit && !g.paid && !bathMode && !bathFading && !bathLanding) bathSendHome(g);
      g.t += dt; s.age += dt;
      if (g.st === 'wait' && !g.paid) bathStartGuest(g);
      var physical = !!g.manual;
      if (physical) {
        bathToolGuestTick(g, dt);
      } else if (g.st === 'hop') {
        var h = g.hop;
        if (h.next === 'plunge' && !h.t) {
          // Two guests take off from separate points on the dry landing.
          if (!g.slot) { h.tx -= 62; h.duration += 0.35; }
          h.ty = BATH_FLOORS[0].fr * TILE - s.r;
        }
        h.t = Math.min(h.duration, h.t + dt);
        var k = h.t / h.duration;
        s.x = h.x + (h.tx - h.x) * k;
        s.y = h.y + (h.ty - h.y) * k - Math.sin(k * Math.PI) * h.height;
        if (k >= 1) {
          g.st = h.next; g.t = 0; g.hop = null; s.squashV = 2;
          s._ground = g.st === 'wait' || g.st === 'leave';
          if (g.st === 'soak') { g.manual = true; physical = true; s.vx = 45; s.vy = 70; }
        }
      } else if (g.st === 'plunge') {
        bathGuestLaunch(g); physical = true;
        bathToolGuestTick(g, dt);
      } else if (g.st === 'soak') {
        // Older scripted soaks migrate onto the same physical path.
        g.manual = true; physical = true; bathToolGuestTick(g, dt);
      } else if (g.st === 'leave') {
        s.wet = 0;
        bathBeginHop(g, 20.5 * TILE, BATH_FLOORS[0].fr * TILE - s.r, 0.85, 32, 'exit');
      } else if (g.st === 'exit') {
        if (bathReleaseGuest(g)) bathGuests.splice(i, 1);
        continue;
      }
      if (!physical) { s.vx = (s.x - oldX) / dt; s.vy = (s.y - oldY) / dt; }
      if (physical && !g.revisit) bathGuestSoakTick(g, dt);
      if (!physical) s.settled = g.st === 'wait';
      skySlimeExpression(s, Math.min(dt, 1 / 60));
      if (g.st === 'soak') s.eye = 0.2 + Math.sin(g.t * 0.8) * 0.035;
    }
    if (bathGuests.length === 2) bathGuestPair(bathGuests[0], bathGuests[1]);
    if (bathMode && typeof bathPlayTick === 'function') bathPlayTick(dt);
    if (typeof bathStreamMix === 'function') bathStreamMix();
    if (bathMode) for (var i = 0; i < bathGuests.length; i++) {
      var guest = bathGuests[i];
      if (guest.st !== 'exit' && !guest.loft) bathGuestColliders.push(bathGuestBoundary(guest.s, guest.oldContour, dt));
      guest.oldContour = null;
    }
    bathToolCollider();
  }

  function bathGuestHitRadius(g) {
    return Math.max(g.s.r + 10, 22 / Math.max(0.1, worldScale));
  }
  function bathGuestAt(x, y, waiting) {
    // Invisible touch padding keeps small visitors easy to select. Pick the
    // nearest body when two waiting guests share that padding.
    var nearest = null, distance = Infinity;
    for (var i = 0; i < bathGuests.length; i++) {
      var g = bathGuests[i];
      if (g.paid || (waiting && g.st !== 'wait')) continue;
      var d = Math.hypot(x - g.s.x, y - g.s.y);
      if (d <= bathGuestHitRadius(g) && d < distance) { nearest = g; distance = d; }
    }
    return nearest;
  }
  function bathGuestPointer(x, y) {
    var nearest = bathGuestAt(x, y, true);
    if (!nearest) return false;
    bathServe(nearest.s.id); return true;
  }
  function bathDrawGuests() {
    bathSkinDrawFlakes(ctx);
    ctx.save();
    for (var w = 0; w < bathWetFloor.length; w++) {
      var wet = bathWetFloor[w];
      ctx.globalAlpha = (1 - wet.t / 1.3) * 0.6; ctx.fillStyle = BLD.metalPale;
      ctx.fillRect(wet.x - 5 - wet.t * 5, wet.y - 2, 10 + wet.t * 10, 2);
    }
    ctx.restore();
    for (var i = 0; i < bathGuests.length; i++) {
      var g = bathGuests[i];
      bathGuestDraw(g.s);
    }
    if (!bathMode) bathDrawGuestLabels(ctx);
  }
  function bathGuestStatus(g) {
    if (g.paid) return g.revisit ? 'going home' : 'paid';
    if (bathTool.held === g) return 'held';
    if (g.revisit) return 'visiting';
    if (g.st === 'hop' || g.st === 'plunge') return g.served ? 'jumping' : 'arriving';
    if (g.st === 'wait') return 'waiting';
    if (g.loft) {
      var pool = bathLofts[g.loft];
      if (pool.count <= 350) return pool.count ? 'too shallow' : 'dry';
      if (!bathLoftReady(g)) return pool.temp > 48 ? 'too hot' : 'cooling';
    }
    if (!(g.s.wet > 0.25)) {
      if (Math.abs(g.s.vy) > 54 && !g.loft) return 'airborne';
      if (g.s._playSupport && g.s._playSupport.key === 'raft') return 'on raft';
      return g.soak > 0 ? 'paused' : 'playing';
    }
    if (!g.loft) {
      if (bathWater < BATH_MIN_WATER) return 'too shallow';
      if (!bathCanServe()) return bathThermalTemperature() > 48 ? 'too hot' : 'too cold';
    }
    var left = Math.ceil(BATH_VISIT.seconds - g.soak);
    return left > 0 ? left + 's left' : 'shedding';
  }
  // Labels share screen coordinates so the second one can dodge the first
  // even as the two soft bodies touch. Draw above the brush and spray.
  function bathDrawGuestLabels(c) {
    c.save(); c.setTransform(dpr,0,0,dpr,0,0);
    var width = canvas.width/dpr, tight = canvas.height/dpr < 500;
    c.font = 'bold ' + (tight?11:13) + 'px ' + bathFace;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    var last, h = tight ? 18 : 22;
    for (var i = 0; i < bathGuests.length; i++) {
      var g = bathGuests[i], s = g.s;
      if (g.paid || g.st === 'hop' || g.st === 'plunge') continue;
      var progress = !g.revisit && (g.soak>0 || g.st==='soak');
      var name = p3Name(s.id), desc = bathGuestStatus(g);
      var earning = desc.indexOf('s left') > 0 || desc === 'shedding';
      if (width < 1001 && (earning || desc==='held' || desc.indexOf('too ')===0)) name += ' · ' + desc.replace(' left','');
      var w = Math.max(42,Math.ceil(c.measureText(name).width)+16);
      var x = (s.x-cam.x)*worldScale, r = s.r*worldScale;
      var center = (s.y-cam.y)*worldScale, y = center - r - h/2 - (tight ? 4 : 8);
      if (y < 55 + h/2 || (bathTool.held===g && bathTool.mode==='claw')) {
        if (center < 53) continue;
        x += (x > width*0.5 ? -1 : 1)*(w/2+r+5);
        y = Math.max(55+h/2,center-2);
      }
      if ((bathSpecial==='brush'||bathSpecial==='paddle') && bathHand.show &&
          Math.abs(bathHand.x-s.x) < s.r*2 && Math.abs(bathHand.y-s.y) < s.r*2) x -= w/2 + 9;
      x = Math.max(4+w/2, Math.min(width-4-w/2,x));
      if (last && Math.abs(last.y-y)<h+3 && Math.abs(last.x-x)<(last.w+w)/2+4) {
        if (last.y-h-3>55+h/2) y=last.y-h-3;
        else x = last.x + (x<last.x?-1:1)*((last.w+w)/2+4);
      }
      last = {x:x,y:y,w:w};
      var left = Math.round(x-w/2), top = Math.round(y-h/2);
      c.fillStyle = '#10242cf5'; c.strokeStyle = earning?'#88e1cb':'#dfb06f'; c.lineWidth = 1;
      hearthChamfer(c,left+0.5,top+0.5,w,h,5); c.fill(); c.stroke();
      c.fillStyle = '#fff1ce'; c.fillText(name, x,top+h/2+(progress?-1:1));
      if (progress) {
        c.fillStyle = '#39525a'; c.fillRect(left+5,top+h-3,w-9,3);
        c.fillStyle = earning?'#89f8cd':'#ffd089';
        c.fillRect(left+5,top+h-3,(w-9)*Math.min(1,g.soak/BATH_VISIT.seconds),3);
      }
    }
    c.restore();
    for (var f = 0; f < bathFloats.length; f++) {
      var p = bathFloats[f];
      ctx.save(); ctx.globalAlpha = 1 - p.t / 2;
      ctx.font = 'bold 22px ' + UI_FONT; ctx.textAlign = 'center'; ctx.fillStyle = BLD.goldPale;
      ctx.fillText(p.s, p.x, p.y - p.t * 22); ctx.restore();
    }
  }
  function bathHUDHeight() { return 0; }
  function bathDrawPerformance(c, L) {
    // Share the wall's navigation row without covering the pause or leave target.
    var navWidth = L.controls.x + L.controls.w;
    var r = { x: 60, y: 8, w: Math.min(96, navWidth - 154), h: 44 };
    var size = r.w < 60 ? 10 : 11;
    hearthPlate(c, r, false);
    hearthText(c, GAME_VERSION, r.x + r.w / 2, r.y + 13, size, BLD.cream, 'center');
    hearthText(c, (perfFps || 0) + ' FPS', r.x + r.w / 2, r.y + 30, size, BLD.goldPale, 'center');
  }
  function bathDrawServiceHUD() {
    var L = hearthRoomLayout();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    hearthDrawNav(ctx, 'bath');
    if (devMode) bathDrawPerformance(ctx, L);
    bathServiceButtons = [];
  }
  function bathServicePointer(x, y) {
    for (var i = 0; i < bathServiceButtons.length; i++) {
      var b = bathServiceButtons[i];
      if (hearthContains(b, x, y)) {
        bathAddWater();
        return true;
      }
    }
    return false;
  }
  function bathServiceSave() {
    // SaveBuild serializes this before mineralLiquids. Flush floor spills
    // now so saving between drain ticks cannot restore already lost water.
    if (bathRoomReady) bathDrainFloor(true);
    return { version: 7, layout: 1, lodge: typeof bathHouseSave === 'function' ? bathHouseSave() : null,
      silos: bathSiloSave(), thermal: bathThermalSave(), workshop: hearthRoomSave(), fire: bathFire, heat: bathHeat, pour: bathPour, lost: bathLostWater, served: bathServed, introSeen: bathIntroSeen,
      floors: bathFloorsOwned.slice(), ready: bathRoomReady, supplies: bathSupplies.slice(),
      guests: bathGuests.map(function (g) {
        return { s: skySlimeRecord(g.s), slot: g.slot, st: g.st, t: g.t, paid: g.paid,
          revisit: !!g.revisit, loft: g.loft || '', person: typeof bathPersonSave === 'function' ? bathPersonSave(g) : null,
          served: g.served, soak: g.soak, skin: g.skin, manual: !!g.manual, hop: g.hop ? Object.assign({}, g.hop) : null };
      }) };
  }
  function bathMigrateLevelRim() {
    // Move existing basin parcels through the ordinary mutation journal.
    // Rebin parked parcels too; their store key follows the new position.
    var F = BATH_FLOORS[0], tub = F.tubs[0], shifted = [];
    var x0 = tub[0] * TILE, x1 = (tub[1] + 1) * TILE;
    var y0 = (F.fr - 2) * TILE, y1 = (F.fr + 6) * TILE;
    var shift = TILE + F.rim - 12;
    liquidToolSync();
    for (var i = liquidCount - 1; i >= 0; i--) {
      if (liquidX[i] < x0 || liquidX[i] >= x1 || liquidY[i] < y0 || liquidY[i] >= y1) continue;
      shifted.push([liquidType[i], liquidX[i], liquidY[i] + shift, liquidVX[i], liquidVY[i],
        typeof liquidOrigin === 'undefined' ? 0 : liquidOrigin[i]]);
      removeLiquidParticle(i);
    }
    shifted.forEach(function (p) {
      if (addLiquidParticle(p[0], p[1], p[2], p[3], p[4], p[5]) < 0) mineralLiquidPark(p[0], p[1], p[2]);
    });
    shifted = [];
    Object.keys(mineralLiquidParked).forEach(function (key) {
      var data = mineralLiquidParked[key];
      for (var i = data.length - 3; i >= 0; i -= 3) {
        if (data[i + 1] < x0 || data[i + 1] >= x1 || data[i + 2] < y0 || data[i + 2] >= y1) continue;
        shifted.push([data[i], data[i + 1], data[i + 2] + shift]);
        var last = data.length - 3;
        data[i] = data[last]; data[i + 1] = data[last + 1]; data[i + 2] = data[last + 2]; data.length -= 3;
      }
      if (!data.length) delete mineralLiquidParked[key];
    });
    shifted.forEach(function (p) { mineralLiquidPark(p[0], p[1], p[2]); });
  }
  function bathServiceRestore(data) {
    if (typeof bathHouseInit === 'function') {
      bathHouseInit(data && data.lodge);
      // Residents and arriving guests retain the names used in their old book.
      if (data && !data.lodge && typeof skySlimeSerial === 'number') bathHouse.legacyThrough = skySlimeSerial - 1;
    }
    if (typeof bathArrivalReset === 'function') bathArrivalReset();
    bathTapReset();
    bathToolReset();
    bathThermalReset(); bathSiloReset();
    bathGuests.length = 0; bathGuestColliders.length = 0; bathFloats.length = 0; bathSkinFlakes.length = 0;
    bathRoomReady = false; bathSyncCollision(); banyaX = -1; bathFoundationReady = false; bathDrainT = 0;
    bathFloorsOwned = [true, false, false, false, false];
    bathSupplies = [0, 0, 0, 0, 0];
    bathFire = 0; bathHeat = 0; bathPour = 0; bathWater = 0; bathLostWater = 0;
    hearthRoomRestore(data && data.workshop, data && Number(data.fire) || 0);
    bathServed = 0; bathIntroSeen = false; bathNotice = ''; bathNoticeT = 0;
    if (!data) return;
    // GPU output restarts at zero while the saved hot fuel re-enters the solver.
    // Preserve its last fire indicator, bounded by the actual remaining fuel.
    bathFire = data.workshop ? skySlimeClamp(Number(data.fire) || 0, 0, hearthBeds.boiler.fuelSeconds) :
      skySlimeClamp(Number(data.fire) || 0, 0, BATH_LEGACY_FIRE_SECONDS);
    bathHeat = skySlimeClamp(Number(data.heat) || 0, 0, 1);
    bathThermalRestore(data.thermal, bathHeat);
    bathPour = bathSiloAmount(data.pour);
    bathLostWater = Math.max(0, Number(data.lost) || 0);
    bathServed = Math.max(0, Number(data.served) || 0);
    bathIntroSeen = !!data.introSeen;
    for (var f = 0; f < 5; f++) {
      bathFloorsOwned[f] = f === 0 || !!(data.floors && data.floors[f]);
      bathSupplies[f] = Math.max(0, Math.floor(Number(data.supplies && data.supplies[f]) || 0));
    }
    bathSiloRestore(data.silos, bathPour); bathPour = 0;
    // The carved grid and real water are already in the world/liquid save.
    // Re-arm the heater on next entry without filling the bath a second time.
    if (!data.layout) bathMigrateLevelRim();
    bathRoomReady = !!data.ready && data.version >= 4 && data.layout >= 1;
    bathSyncCollision();
    var list = Array.isArray(data.guests) ? data.guests : [];
    for (var i = 0; i < Math.min(bathGuestCap, list.length); i++) {
      var src = list[i], s = skySlimeHydrate(src.s);
      if (!s || bathGuests.some(function (g) { return g.s.id === s.id; })) continue;
      var st = ['hop', 'wait', 'plunge', 'soak', 'leave', 'exit', 'play'].indexOf(src.st) >= 0 ? src.st : 'wait';
      var hop = src.hop;
      if (st === 'hop' && (!hop || !isFinite(hop.x + hop.y + hop.tx + hop.ty + hop.duration + hop.height + hop.t) || hop.duration <= 0)) st = 'wait';
      var slot = src.slot === 1 ? 1 : 0;
      if (bathGuests.some(function (guest) { return guest.slot === slot; })) slot = 1 - slot;
      var g = { s: s, slot: slot, st: st, t: Number(src.t) || 0, paid: !!src.paid,
        served: !!src.served, manual: !!src.manual, soak: skySlimeClamp(Number(src.soak) || 0, 0, BATH_VISIT.seconds),
        hop: st === 'hop' ? Object.assign({}, hop) : null };
      if (!g.manual && !g.served && st !== 'wait' && !(st === 'hop' && hop.next === 'wait')) g.st = 'wait';
      if (((Number(data.version) || 0) < 4 || !data.layout) && !g.served && !g.manual) {
        g.st = 'wait'; g.hop = null;
        s.x = bathGuestQueueX(slot); s.y = BATH_FLOORS[0].fr * TILE - s.r;
      }
      if (!data.layout) {
        var tub = BATH_FLOORS[0].tubs[0], shift = TILE + BATH_FLOORS[0].rim - 12;
        if (s.x >= tub[0] * TILE && s.x <= (tub[1] + 1) * TILE) s.y += shift;
        if (g.hop) {
          if (g.hop.x >= tub[0] * TILE && g.hop.x <= (tub[1] + 1) * TILE) g.hop.y += shift;
          if (g.hop.tx >= tub[0] * TILE && g.hop.tx <= (tub[1] + 1) * TILE) g.hop.ty += shift;
        }
      }
      if (g.paid) s.bathed = true;
      if (g.paid && g.st === 'soak') g.st = 'leave';
      bathSkinInit(g, Array.isArray(src.skin) ? src.skin : null);
      g.revisit = !!src.revisit;
      g.loft = src.loft === 'cold' || src.loft === 'falls' ? src.loft : '';
      if (typeof bathPersonRestore === 'function') bathPersonRestore(g, src.person);
      s.visit = 'inside'; bathGuests.push(g);
      // Save migrations and interrupted transitions cannot duplicate a visitor.
      for (var j = skySlimes.length - 1; j >= 0; j--) if (skySlimes[j].id === s.id) skySlimes.splice(j, 1);
    }
  }

  function bathRetireGarden(saved) {
    if (!saved || !Array.isArray(saved.lots)) return;
    var prices = [180, 650, 1800, 4800], rewards = [260, 900, 2600, 6000];
    var materials = [[], [['copper', 3]], [['iron', 3], ['amber', 1]], [['amethyst', 2], ['gold', 1]]];
    for (var i = 0; i < Math.min(4, saved.lots.length); i++) {
      var lot = saved.lots[i];
      if (!lot || !lot.owned) continue;
      money += prices[i] + (lot.ready ? rewards[i] : 0);
      materials[i].forEach(function (m) { money += (ORES[m[0]].value || 0) * m[1]; });
      var cL = DECK_LEFT_COL - 16 - i * 15, x0 = (cL - 1) * TILE, x1 = (cL + 12) * TILE;
      var y0 = SKY_ROWS * TILE, y1 = (SKY_ROWS + 3) * TILE;
      for (var t = 0; t < 5; t++) bathSupplies[t] += liquidExtractRect(x0, y0, x1, y1, t, 200000);
      for (var r = SKY_ROWS; r <= SKY_ROWS + 2; r++) for (var c = cL - 1; c <= cL + 11; c++) {
        if (!world[r] || c < 0 || c >= COLS) continue;
        if (!world[r][c] || world[r][c].type === 'foundation') world[r][c] = { type: 'dirt', hp: ORES.dirt.hp };
        delete terrainClearedKinds[r + ':' + c];
      }
      for (var s = 0; s < skySlimes.length; s++) {
        var guest = skySlimes[s];
        if (guest.x >= x0 - guest.r && guest.x <= x1 + guest.r && guest.y > y0 - guest.r && guest.y < y1) {
          guest.y = y0 - guest.r - 2; guest.vx = 0; guest.vy = 0;
        }
      }
      if (player.x + PLAYER_W > x0 && player.x < x1 && player.y + PLAYER_H > y0 && player.y < y1) {
        player.y = y0 - PLAYER_H - 2; player.renderY = player.y;
      }
    }
  }
