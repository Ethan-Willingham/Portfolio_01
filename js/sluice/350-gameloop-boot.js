  /* ---- Audio hooks ----
     Phase B wiring between the game and the standalone SluiceAudio engine
     (js/audio.js, loaded by sluice.html). audioUpdate(dt) is called once per
     frame from the game loop; it polls game state and pushes context changes
     to the engine. Wrapped in try/catch so an audio bug can never break the
     loop. NOTE: this lives in the SAME fragment as loop() on purpose, at IIFE
     top level. It used to be its own fragment (356) but that landed inside a
     boot scope that spans the 350 boundary (350 ends net +1 brace), making
     audioUpdate a nested, unreachable function -> "audioUpdate is not defined"
     -> the loop threw every frame -> black screen (v23.65/66). Keep it here.

     Current-game mapping (towns + No Man's Zone expansion not built yet):
       above ground  -> 'towns' : warm cues with quiet intervals
       underground   -> 'underground' : depth/danger select the next cue
       elevation     -> current songs and quiet intervals continue across boundaries
       death         -> the lament one-shot, fired once on the gameOver edge
       day/night     -> night thins/darkens the above-ground music
       fast fall     -> the filter dips for a muffled plunge */
  var _audio = { mode: null, gameOver: false, falling: false, danger: false, depthRows: -1, tod: -1,
                 alertFuel: false, alertHull: false, roomAge: 0 };

  // Sample the open space around the cab on cell changes. A long, narrow
  // shaft returns a shorter tail than a chamber with air on several sides.
  function audioSpace() {
    var col = Math.floor((player.x + PLAYER_W/2) / TILE);
    var row = Math.floor((player.y + PLAYER_H/2) / TILE);
    if (row === _audio.roomRow && col === _audio.roomCol && _audio.roomAge > 0) return;
    _audio.roomRow = row; _audio.roomCol = col; _audio.roomAge = .4;
    var space = 0;
    for (var dr = -1; dr <= 1; dr++) for (var dc = -1; dc <= 1; dc++) {
      if (!(dr || dc)) continue;
      for (var i = 1; i <= 7 && !tileAt(row + i * dr, col + i * dc); i++) space++;
    }
    SluiceAudio.sfx.ambience.space(Math.min(1, space / 44));
  }
  function audioUpdate(dt) {
    if (typeof SluiceAudio === 'undefined' || !SluiceAudio) return;
    try {
      // death: fire once on the transition into game-over; while dead, leave
      // the soundscape to death() (it stopped the beds + ducked).
      if (gameOver && !_audio.gameOver) {
        // The crunch that precedes the lament (SFX_BIBLE §10: death's SFX
        // side starts with hull-hit + land-damage; the music side is death()).
        // The rig's own rupture adds its panned blast in deathFrameTick.
        // A fatal fall already played its contact cue on this frame.
        if (!deathInfo || deathInfo.type !== 'fall') { sfxPlay('hull-hit'); sfxPlay('land-damage'); }
        SluiceAudio.death(); drillSfxActive = false; drillSfxMat = null; _audio.mode = null; _audio.danger = false;
      }
      // Revive edge: the player just left the death scene (respawn or restart).
      // Cut the death lament — it is a music-bus one-shot, so the resumed world
      // track (setMusic below) only layers over it; without this it plays on to
      // the end of the clip. _audio.mode is null here, so setMusic re-fires too.
      if (!gameOver && _audio.gameOver && typeof SluiceAudio.revive === 'function') {
        SluiceAudio.revive();
      }
      _audio.gameOver = gameOver;
      if (gameOver) return;

      // surface vs underground, with a hysteresis band so it does not flap
      // when the player hovers at the lip of a shaft.
      var down = (SKY_ROWS + 50) * TILE;                  // ~50 blocks deep: prefer underground for the next cue
      var up   = (SKY_ROWS + 48) * TILE;                  // ~48 blocks: prefer surface cues again (hysteresis)
      var underground = (_audio.mode === 'underground') ? (player.y > up) : (player.y > down);
      // Give the mine, town and open valley different playlists. Short
      // trips across a boundary never interrupt a song or restart a gap.
      var inShop = shopOpen || shopState !== 'closed';
      var outsideTown = Math.abs(player.x / TILE - DECK_CENTER_COL);
      var travel = outsideTown > (_audio.mode === 'travel' ? 35 : 46) || lunarAltitude() > 60;
      var mode = bathMode || inShop ? 'towns' : underground ? 'underground' :
        (travel && player.y < (SKY_ROWS + 4) * TILE ? 'travel' : 'towns');
      if (SluiceAudio.listen) SluiceAudio.listen(inShop ? 'desk' : bathMode ? 'bath' : 'mine',
        drillSfxActive || !!siphon.flow || liveBombs.length > 0 || !!p3Watch,
        player.fuel < .3 * maxFuel || player.hull < .3 * getMaxHull());
      if (mode !== _audio.mode || SluiceAudio.musicMode() !== mode) { SluiceAudio.setMusic(mode); _audio.mode = mode; _audio.depthRows = -1; }

      // Low-fuel / low-hull stings (Affect): ONE sting per excursion below
      // the 30% warning band. Warning SFX stay immediate; L4 is eligible for
      // the next music interval. Re-arm only after recovering past 40% so
      // gauge jitter cannot re-fire the warning.
      var fuelFrac = maxFuel ? (player.fuel / maxFuel) : 1;
      var maxH = (typeof getMaxHull === 'function') ? getMaxHull() : 0;
      var hullFrac = maxH ? (player.hull / maxH) : 1;
      if (fuelFrac < 0.30 && !_audio.alertFuel) { _audio.alertFuel = true; sfxPlay('alert-fuel'); }
      else if (fuelFrac > 0.40) _audio.alertFuel = false;
      if (hullFrac < 0.30 && !_audio.alertHull) { _audio.alertHull = true; sfxPlay('alert-hull'); }
      else if (hullFrac > 0.40) _audio.alertHull = false;

      // Feed actual depth on both sides of the music-context boundary, so the
      // filter cannot jump from zero to 50 rows when the preferred cue changes.
      var rows = Math.max(0, Math.floor(player.y / TILE) - SKY_ROWS);
      if (rows !== _audio.depthRows) { SluiceAudio.setDepth(rows); _audio.depthRows = rows; }
      if (underground) {
        var danger = (fuelFrac < 0.30) || (hullFrac < 0.30);
        if (danger !== _audio.danger) { SluiceAudio.setDanger(danger); _audio.danger = danger; }
      } else {
        if (_audio.danger) { SluiceAudio.setDanger(false); _audio.danger = false; }
        // day/night: 1 at noon (bright/full), 0 at midnight (thin/dark).
        var day = 0.5 + 0.5 * Math.sin((timeOfDay - 0.25) * 6.2831853);
        if (Math.abs(day - _audio.tod) > 0.02) { SluiceAudio.setTimeOfDay(day); _audio.tod = day; }
      }

      // fast fall: muffled rush while plunging, opens back up on landing.
      var falling = (player.vy > 320) && !player.onGround;
      if (falling !== _audio.falling) { SluiceAudio.fall(falling); _audio.falling = falling; }

      // Move the listening point within a one-tile margin. Hovering at a
      // seam should not keep starting two long room fades over one another.
      if (SluiceAudio.sfx && SluiceAudio.sfx.ambience) {
        var depth = player.y / TILE - SKY_ROWS;
        var z = _audio.zoneDepth;
        _audio.zoneDepth = z = z == null || Math.abs(depth - z) > 3 ? depth :
          Math.max(depth - 1, Math.min(depth + 1, z));
        var zone, air = 0, shower = 0, altitude = lunarAltitude();
        if (bathMode) zone = 'banya';
        else if (inShop) zone = 'station';
        else if (altitude > 60) zone = 'moon';
        else if (z < 4) {
          air = Math.max(0, Math.min(1, (22 - depth * TILE) / 46)) * (1 - lunarEase((altitude - 43) / 17));
          zone = day > .35 ? 'surface-day' : 'surface-night';
          // A front can arrive before its first drop, or leave while rain
          // is still falling. Match the particle emitter, including squalls.
          if (weatherTune.enabled && !PERF_DISABLE_WEATHER && air > 0) {
            var amount = worldRainEnabled ? (PERF_DISABLE_WATER ? 0 : rain.intensity) : weather.pcp;
            var snowing = weatherPrecipType() === 'snow';
            if (WEATHER_MOODS[weather.mood].lit && amount > (_audio.zone === 'storm' ? .24 : .4)) zone = 'storm';
            else if (snowing && amount > (_audio.zone === 'snow' ? .016 : .04)) zone = 'snow';
            if (!snowing && amount > .015) shower = amount * air;
          }
        } else {
          _audio.roomAge -= dt;
          audioSpace();
          var layer = getLayerAt(SKY_ROWS + Math.floor(z), Math.floor(player.x / TILE));
          zone = layer.dangerous ? 'magma' : z < 60 ? 'shallow' : z < 130 ? 'mid' : 'deep';
        }
        if (zone !== _audio.zone || SluiceAudio.sfx.ambience.zone() !== zone) {
          SluiceAudio.sfx.ambience.setZone(zone);
          _audio.zone = zone;
        }
        if (shower > 0) sfxLoop('amb-rain', {gain:.43 * Math.sqrt(shower),
          filter:1600 + 4900 * shower, ramp:.45});
        else sfxStopLoop('amb-rain', 350);
        var breeze = Math.abs(surfaceWind.current || 0) * air;
        if (breeze > .08) sfxLoop('fall-wind', {gain:(zone === 'snow' ? .23 : .16) * breeze * breeze,
          pitch:.68 + .4 * breeze, filter:780 + breeze * 1500, ramp:.28});
        else sfxStopLoop('fall-wind', 200);

        // Consume the strike even indoors. A stronger flash sounds closer.
        if (_audio.strikes !== weather.strikes) {
          _audio.strikes = weather.strikes;
          if (weather.strikes && zone === 'storm' && depth <= 0 && !bathFading && !p3Pane && weather.flash >= .8) {
            var close = Math.min(1, (weather.flash - .8) * 2);
            sfxPlay('thunder', {gain:(.11 + .12 * close) * air, delay:2.1 - 1.64 * close,
              pan:(weather.flashT - 8) * .085, rate:.94 + .09 * close});
          }
        }
      }

      // Rig engine voice (the player is a vehicle, SFX_BIBLE §10): a deep
      // idle hum while parked, the drive loop while rolling, pitch by speed.
      // sfxLoop is a per-frame drive — the engine watchdog self-silences it
      // the moment these calls stop (pause, shop, death, rover ride).
      var seated = !bathMode && !inShop && !roverMode;
      // Resolve the jet after movement and drill initiation. Drilling can
      // return early from update(), so this also cuts an existing flight
      // voice immediately when the drill takes over. Bite-through glides
      // and brief ground-flag flicker in a tunnel never count as flight.
      if (SluiceAudio.flight) {
        SluiceAudio.flight({ spool: !seated || drilling || player.drillGlideT > 0 ? 0 : rocketJetVisible() ? 1 : player.divePower || 0, fx: player.fx, dt: dt });
      }
      if (!seated && drillSfxActive) {
        SluiceAudio.sfx.drill.stop(); drillSfxActive = false; drillSfxMat = null;
      }
      // Mining can retain the entry velocity while locking the rig in place.
      // That stale velocity must not keep the ground drive sounding either.
      var planted = seated && !drilling && !drillSfxActive && !(player.drillGlideT > 0) && player.onGround;
      var spd = Math.abs(player.vx), roll = planted ? Math.min(1, Math.max(0, (spd - 8) / 155)) : 0;
      if (roll > 0) {
        var load = player.softLoad || 0;
        var sand = load * (player.softSand || 0), powder = load - sand;
        var speed = Math.min(1, spd / 245), slip = player.softPlow || 0;
        // Let the links brighten a little with speed. Snow muffles the metal,
        // and plowing a deep bank adds crunch without drowning out the drive.
        var tread = Math.sqrt(roll);
        sfxLoop('rig-drive', {gain:tread * (1 - .37 * load),
          pitch:.65 + .58 * speed + .08 * slip, filter:1420 + 350 * speed - 500 * powder, ramp:.12});
        var push = tread * (.46 + .12 * Math.min(1, slip));
        if (powder > .04) sfxLoop('track-snow', {gain:push * Math.sqrt(powder), pitch:.83 + .34 * speed, filter:1650});
        else sfxStopLoop('track-snow', 90);
        if (sand > .04) sfxLoop('track-gravel', {gain:push * Math.sqrt(sand), pitch:.77 + .4 * speed, filter:1950});
        else sfxStopLoop('track-gravel', 90);
      } else {
        sfxStopLoop('rig-drive', 75); sfxStopLoop('track-snow', 88); sfxStopLoop('track-gravel', 88);
      }
      if (planted && roll < .65) {
        // Let a stationary rig settle to a soft idle instead of droning
        // over the environment while the player reads or plans a route.
        _audio.idle = Math.min(15, (_audio.idle || 0) + dt);
        sfxLoop('rig-hum', {gain:(.36 + .45 * Math.exp(-_audio.idle / 3)) * (1 - roll), ramp:.22});
      } else {
        _audio.idle = 0; sfxStopLoop('rig-hum', 95);
      }

      // Reuse the air loop. The brass slide admits a soft draft, then
      // opens up to a brighter hiss as vapor reaches the outlet.
      if (bathMode && !bathFading && !gamePaused) {
        var slide = bathVentOpening(), steam = bathVentFlow();
        if (slide || steam > .02) sfxLoop('air-hose',{gain:.07*slide+.16*steam,
          pitch:.63+.22*slide,filter:820+1700*steam,pan:-.28,ramp:.12});
        else sfxStopLoop('air-hose',130);
      }
      if(!inShop && !bathMode && !p3Pane && !gamePaused && player){
        washAudioTick();
        var jet=p4Fan.power;
        if(jet>.02)sfxLoop('air-hose',{gain:.48*jet,pitch:.84+.26*jet,filter:1150+jet*2020,ramp:.06});
        else sfxStopLoop('air-hose',55);
        // Count water in the small ring just outside the rig's hull.
        // Hysteresis prevents a lone drop starting a chain of splashes.
        if(worldRainEnabled && rain.waterCells!==_audio.lastCells){
          _audio.lastCells=rain.waterCells;
          var wet=0,px=player.x+PLAYER_W*.5,py=player.y+PLAYER_H;
          for(var probe=-2;probe<=2;probe++)wet+=rainWaterCount(rainCell(px+probe*7,py+2));
          var inPool=wet>(_audio.inPool?7:22);
          if(inPool!==!!_audio.inPool&&rain.time>(_audio.splashAt||0)){
            var impact=Math.min(1,Math.hypot(player.vx,player.vy)/290);
            if(impact>.11||inPool)sfxPlay(inPool?'liquid-enter':'liquid-exit',{gain:.11+impact*.35});
            _audio.splashAt=rain.time+.9;
          }
          _audio.inPool=inPool;
        }
      }
    } catch (e) { /* never break the game loop over audio */ }
  }

  /* Manual pause button (DOM #gm-pause-btn) lives top-left, the same corner
     the shop's brass BACK/EXIT arrow claims. On a phone the two sat right on
     top of each other (both ~top-left, ~24-32px tall) -> fat-finger misfires.
     A docked rig is already safe and the BACK arrow is the shop's own way out,
     so we hide the generic pause button whenever the shop is open. Desktop
     keeps [Esc]/[P]. Cached edge so we only touch the DOM on a real change. */
  var _pauseBtnHiddenForShop = null;
  function syncPauseBtnForShop() {
    var up = shopOpen || shopState !== 'closed' || ledgerOpen || cargoManifestOpen;
    if (up === _pauseBtnHiddenForShop) return;
    _pauseBtnHiddenForShop = up;
    var pb = document.getElementById('gm-pause-btn');
    if (pb) pb.style.display = up ? 'none' : '';
  }

  /* ---- Bounded catch-up ----
     A late frame used to hand the next frame its whole missed interval:
     more water quanta, slime microsteps and flake sweeps, which made that
     frame late too, until play settled near 30 FPS. Each frame now
     simulates one nominal frame (the median recent interval, so any steady
     rate down to 7 a second runs in real time). Owed time is repaid as one
     extra nominal frame, after an on-time frame that left CPU to spare, or
     at once when two frames are owed: play and water must keep real time on
     a machine that never has any to spare. Whole frames keep the slime ticks
     whole. Owed time beyond four frames is a stall and is dropped. */
  var SIM_LONGEST = LIQUID_LONGEST_FRAME;
  var simDebt = 0, simIntervals = new Float64Array(32), simSorted = new Float64Array(32), simIntervalN = 0;
  var simNominal = 1 / 60, simLastInterval = 0, simLastCpuMs = 0;
  // Long frames owe more water steps, and paying for those can keep frames
  // long on a machine that would hold a good rate if it ever got back to one.
  // After a second of that, let go of what is owed until the GPU has worked
  // off the long frames it was already given, and see. When the queue is empty
  // and frames are still long, the water is not the cause: stop asking.
  var simStuck = 0, simPatience = 1, simLetGo = 0, simEasy = 0, simOurs = 0;
  function simUnstick(interval) {
    if (simLetGo > 0) {
      var queued = gpuGateHead - gpuGateTail > 1;
      simLetGo -= interval;
      simEasy = interval < 0.05 && !queued ? simEasy + 1 : 0;
      simOurs = interval > 0.07 && !queued ? simOurs + 1 : 0;
      if (simEasy >= 3) simLetGo = 0;
      if (simOurs >= 3) { simLetGo = 0; simPatience = 60; }
      return true;
    }
    if (interval > 0.07) simStuck += interval;
    else { simStuck = Math.max(0, simStuck - interval * 4); if (simStuck === 0) simPatience = Math.max(1, simPatience - interval); }
    if (simStuck <= simPatience) return false;
    simLetGo = 1.2; simStuck = simEasy = simOurs = 0; simPatience = Math.min(60, simPatience * 2);
    return true;
  }
  function simFrameStep(interval) {
    simIntervals[simIntervalN & 31] = interval; simIntervalN++;
    if (simUnstick(interval)) { simDebt = 0; simLastInterval = interval; return Math.min(interval, 1 / 30); }
    if (simIntervalN >= 8 && (simIntervalN & 7) === 0) {
      var have = Math.min(32, simIntervalN), seen = simSorted.subarray(0, have);
      seen.set(simIntervals.subarray(0, have)); seen.sort();
      simNominal = Math.min(SIM_LONGEST, Math.max(1 / 240, seen[have >> 1]));
    }
    var spare = simLastInterval <= simNominal * 1.25 && simLastCpuMs <= simNominal * 600;
    simDebt = Math.min(simDebt + interval, Math.max(simNominal * 4, SIM_LONGEST));
    var step = Math.min(simDebt, SIM_LONGEST, simNominal * (spare || simDebt > simNominal * 2.5 ? 2 : 1));
    simDebt -= step;
    simLastInterval = interval;
    return step;
  }

  /* ---- GPU backlog gate (v29.11.0) ----
     Nothing else stops frames piling up behind a busy GPU: the loop keeps
     handing over new ones on time while the picture falls 20 or more frames
     behind the controls. Watch how many frames the GPU has not finished and
     let one display slot pass when that reaches about 26 ms worth. The player
     sees a single repeated frame, and the controls stay current. A GPU that
     keeps up has one or two frames in hand and never gets here.
     `?gpugate=0` turns it off. */
  var GPU_GATE = !/[?&]gpugate=0(?:&|$)/i.test(location.search);
  var gpuGateSent = new Float64Array(32), gpuGateHead = 0, gpuGateTail = 0, gpuGateEpoch = 0;
  var gpuGateSkips = 0, gpuGateStrikes = 0;
  // How long the GPU worked on each frame, for the phone ladder below.
  var gpuDoneAt = 0, gpuTook = 0, gpuTookN = 0;
  function gpuGateWait(now) {
    var waiting = gpuGateHead - gpuGateTail;
    if (!GPU_GATE || waiting < 2) return false;
    var slot = simNominal * 1000, age = now - gpuGateSent[gpuGateTail & 31];
    if (waiting < Math.max(3, Math.ceil(26 / slot)) && age < Math.max(40, slot * 3.5)) return false;
    if (age > 400) {
      // A stall, a lost device or a missed callback must never hold the game.
      // Forget these frames, and give up on the gate if it keeps happening.
      gpuGateEpoch++; gpuGateHead = gpuGateTail = 0;
      if (++gpuGateStrikes > 2) GPU_GATE = false;
      return false;
    }
    gpuGateSkips++;
    return true;
  }
  function gpuGateMark() {
    var water = liquidWGPU, epoch = gpuGateEpoch;
    if (!GPU_GATE || !water || !water.queue || water.failed || gpuGateHead - gpuGateTail >= 31) return;
    var sent = gpuGateSent[gpuGateHead++ & 31] = performance.now();
    function finished() {
      if (epoch !== gpuGateEpoch) return;
      var now = performance.now();
      gpuTook += now - Math.max(sent, gpuDoneAt); gpuTookN++;
      gpuDoneAt = now; gpuGateTail++; gpuGateStrikes = 0;
    }
    try { water.queue.onSubmittedWorkDone().then(finished, finished); } catch (e) { gpuGateHead--; }
  }

  /* ---- What a slow phone gives up instead of water speed ----
     Water and snow always cover the frame's whole time (OWNER RULE, 010).
     When a phone's GPU cannot pay for that, make the lake lighter, least
     visible first. The last rung costs about half of the second:
       step     length of a water step. A falling block still lands and a pile
                still spreads at the same moment. A lake lies about a pixel
                lower at 1.5 and four at 2, and ripples less.
       snow     snow ticks for each water step. Fewer settle piles flatter.
       thrifty  the snow's own air and the water's spacing 15 times a second.
       plain    no reflections.
       sharp    size of the water picture, which the page stretches back up.
       flakes   how much snow falls.
     Phones start on the second rung. A lake, dry ground and the bathhouse
     each keep their own, so a phone that eased off at a lake is ready the
     moment it returns, and play elsewhere keeps its detail. */
  var PHONE_WATER = [
    { step: 1, snow: 2 },
    { step: 1, snow: 1, thrifty: true },
    { step: 1.5, snow: 1, thrifty: true },
    { step: 1.5, snow: 0.5, thrifty: true, plain: true, sharp: 0.75 },
    { step: 2, snow: 0.67, thrifty: true, plain: true, sharp: 0.75, flakes: 0.6 }
  ];
  // A phone's view is so narrow that half its snow was past the edges. Its
  // jets' wind takes one or two steps a frame, not three to five.
  if (isMobile) { SNOW_NEAR = WEATHER_NEAR = 90; snowAir.sweeps = 8; snowAir.longest = 1 / 45; SAVE_SLICE_MS = TERRAIN_AHEAD_MS = 2; }
  function phoneEaseStart() { return { rung: 1, hold: 6000, wait: 20000, raised: false }; }
  var phoneEase = { place: '', lake: phoneEaseStart(), dry: phoneEaseStart(), bath: phoneEaseStart(),
    ms: 0, cpu: 0, frames: 0, skips: 0, gpu: 0, step: 1 };
  function phoneEaseApply(rung, seconds) {
    var water = liquidWGPU, E = phoneEase, R = PHONE_WATER[rung];
    water.snowRate = R.snow;
    water.thrifty = !!R.thrifty;
    snow.plenty = R.flakes || 1;
    // Ease the step length, so a lake settles to its new level instead of
    // dropping. The bath keeps full steps: its level is read off the tub.
    var step = bathMode ? 1 : R.step, most = seconds * 0.8;
    E.step += Math.max(-most, Math.min(most, step - E.step));
    water.stepScale = bathMode ? 1 : E.step;
    // Reflections fade. Their picture is the size of the screen, so the water
    // only shrinks once they are gone.
    reflectionShine = Math.max(0, Math.min(1, reflectionShine + (R.plain ? -seconds : seconds)));
    water.drawScale = reflectionShine > 0 ? 1 : R.sharp || 1;
  }
  function phoneEaseTick(intervalMs, cpuMs) {
    var water = liquidWGPU, E = phoneEase;
    if (!isMobile || phoneTest || !water || !water.simActive || water.failed) return;
    var place = bathMode ? 'bath' : liquidCount - snow.active > (E.place === 'lake' ? 900 : 1500) ? 'lake' : 'dry';
    var P = E[place], last = PHONE_WATER.length - 1;
    if (place !== E.place) {
      // The first lake starts from how busy dry ground kept the GPU, and the
      // place changes before the lake is in view. A wrong guess climbs back.
      if (place === 'lake' && !P.seen) P.rung = Math.max(P.rung, E.gpu > 12 ? 3 : E.gpu > 8 ? 2 : 1);
      P.seen = true; E.place = place;
      E.ms = E.cpu = E.frames = gpuTook = gpuTookN = 0; E.skips = gpuGateSkips;
    }
    phoneEaseApply(P.rung, Math.min(0.1, intervalMs / 1000));
    if (intervalMs > 400) return; // a pause, not play
    E.ms += intervalMs; E.cpu += cpuMs; E.frames++; P.hold -= intervalMs;
    if (E.ms < 700 || E.frames < 5) return;
    var frame = E.ms / E.frames, cpu = E.cpu / E.frames;
    // A browser can hold a phone at 30 frames a second to save its battery,
    // and script can be the slow part. Lighter water helps neither, so look
    // at the GPU's own time. Unknown, only very long frames count. Script that
    // waits for the GPU looks slow too, but then the gate above skips frames.
    var gpu = gpuTookN ? gpuTook / gpuTookN : frame > 40 ? frame : 0;
    var held = frame > 25 && gpu > 14 && (cpu < frame * 0.8 || gpuGateSkips - E.skips > 1);
    E.ms = E.cpu = E.frames = gpuTook = gpuTookN = 0; E.skips = gpuGateSkips; E.gpu = gpu;
    if (!held) last = frame > 40 ? 2 : 0; // nothing the player would miss
    if (P.rung < last) {
      // Long frames owe more steps, which makes them longer. Get out fast.
      P.rung = Math.min(last, P.rung + (frame > 75 ? 2 : 1));
      if (frame > 75) E.step = PHONE_WATER[P.rung].step;
      if (frame > 75 && simLetGo <= 0) { simLetGo = 1.2; simEasy = simOurs = 0; }
      if (P.raised) P.wait = Math.min(180000, P.wait * 3);
      P.raised = false; P.hold = P.wait;
    } else if (P.rung > 0 && P.hold <= 0 && gpu < 11 && (frame < 21 || (P.rung > 1 && gpu < frame * 0.4))) {
      P.rung--; P.raised = true; P.hold = 6000;
    }
  }

  /* ---- Game Loop ---- */
  var ledgerPadHeld = {};
  var cargoManifestPadHeld = {};
  function finishDeathFrame(time,intervalMs,cpuStart) {
    audioUpdate(0);
    gamepadTick(0);
    if (gameOver && !gamePaused && !mobileLandscapeBlocked) deathFrameTick(Math.min(0.25,Math.max(0,intervalMs/1000)));
    if (playPerfActive || playPerfAuto || perfLive.enabled) playPerfFrame(time,intervalMs,cpuStart ? performance.now()-cpuStart : 0,2);
    gameRafId=gamePaused || mobileLandscapeBlocked ? 0 : demoActivity.requestFrame(loop);
  }

  function loop(time) {
    var _perfWatching = perfLiveBegin();
    var _playPerfCPU = _perfWatching ? performance.now() : 0;
    gameRafId = 0;
    if (!requireWaterGPU() || !requireFireGPU()) return;
    if (introPhase !== 'done') {
      if (_perfWatching) perfBucketsRaw = perfNewBuckets();
      var _playLoadingInterval = time - lastTime;
      lastTime = time;
      lastFrameDt = 1 / 60;
      if (window.SluiceLoading && document.getElementById('game-intro').getAttribute('data-state') === 'error') return;
      try { renderLoadingScene(); } catch (e) {
        window.__bootErr = String(e) + '\n' + (e.stack || '');
        if (window.SluiceLoading) window.SluiceLoading.fail(e);
        console.error('Loading render failed:', e);
        return;
      }
      gameRafId = demoActivity.requestFrame(loop);
      if (_perfWatching) playPerfFrame(time, _playLoadingInterval, performance.now() - _playPerfCPU, 3);
      return;
    }
    // v17.82 — if a pause landed between scheduling and firing this frame,
    // bail without rescheduling so the loop dies and the chips idle. resumeGame
    // re-kicks it. (pauseGame also cancels the pending handle; this is backup.)
    if (gamePaused || mobileLandscapeBlocked) { gameRafId = 0; return; }
    // The next frame picks up this slot's time through its longer interval.
    if (gpuGateWait(performance.now())) { gameRafId = demoActivity.requestFrame(loop); return; }
    if (liquidWGPU && liquidWGPU.beginFrame) liquidWGPU.beginFrame();
    // A modal can close after the timestamp of the next queued frame.
    // Such a frame has no simulation time, never a negative timestep.
    var frameIntervalMs = Math.max(0,time - lastTime);
    var dt = frameIntervalMs / 1000;
    if (dt > SIM_LONGEST) dt = SIM_LONGEST;
    lastTime = time;
    if (UI_NEW && gameOver) perfBucketsRaw = perfNewBuckets();
    if (UI_NEW && gameOver) { finishDeathFrame(time,frameIntervalMs,_playPerfCPU); return; }
    if (lunarActive && lunar.depart) {
      // The camera follows elapsed time. The paused valley owes no catch-up
      // ticks when the controls return to the pilot.
      simDebt = 0;
      dt = Math.min(.05,dt);
    } else if (dt > 0) dt = simFrameStep(dt);
    lastFrameDt = dt;
    // v14.21 — fresh raw-bucket slate each frame; perfMark fills it, the
    // hitch capture below snapshots it. The EMA perfBuckets persists.
    perfBucketsRaw = perfNewBuckets();

    // Keep the DOM pause button clear of the shop's BACK arrow (see above).
    syncPauseBtnForShop();
    // Capture an upward crossing even if thrust was released on the last
    // metre. A high-altitude save can still enter on the next lift input.
    if (!lunarActive && lunarAltitude()>=LUNAR_CROSSING && (player.vy<0 || lunarLift()) &&
        !gameOver && !gameWon && !bathMode && !bathFading && !shopOpen && shopState==='closed' &&
        !ledgerOpen && !cargoManifestOpen && !p3Pane && !itemWheel.open &&
        !roverMode && !softPlayEnabled && !seamCreditsOn && !seamExtractTiles) lunarBegin();
    if (lunarActive) {
      gamepadTick(dt);
      if (gamePaused || mobileLandscapeBlocked) return;
      updateZoomLerp(dt);
      lunarTick(dt);
      if (lunarActive) drawLunarScene(dt);
      else {
        // Paint the handoff frame at the same camera position as the landing.
        updateCamera();
        if (typeof p3Refresh === 'function') p3Refresh();
        render();
      }
      sampleFrameRate(performance.now());
      if (_perfWatching) playPerfFrame(time,frameIntervalMs,performance.now()-_playPerfCPU,1);
      gameRafId=demoActivity.requestFrame(loop);
      return;
    }
    if (typeof p3Refresh === 'function') p3Refresh();
    if (perfFrameSamples.length && (p3Pane || cargoManifestOpen || ledgerOpen)) resetFrameRateReadout();
    // These panes freeze the world before audioUpdate runs. Park its
    // mechanisms immediately and hold new songs until play resumes.
    if (p3Pane || cargoManifestOpen || ledgerOpen) {
      if (!_audio.reading && window.SluiceAudio) {
        _audio.reading = true;
        SluiceAudio.stopActionSfx();
        drillSfxActive = false; drillSfxMat = null;
        SluiceAudio.listen('desk', false, false);
      }
      if (p3Pane && ['counter','supply','rig','exhaust','earth'].includes(p3Pane) && window.SluiceAudio)
        SluiceAudio.sfx.ambience.setZone('station');
    } else _audio.reading = false;
    if (p3Pane) {
      if(typeof gamepadTick==='function')gamepadTick(dt);
      gameRafId = gamePaused ? 0 : demoActivity.requestFrame(loop);
      return;
    }
    // The cargo inspector owns the full frame before gameplay hotkeys,
    // purchases, damage, or consumables can run. I also accepts polled input.
    if (!cargoManifestOpen && (keys['i'] || keys['I'])) {
      keys['i'] = keys['I'] = false;
      cargoManifestToggle();
    }
    if (cargoManifestOpen) {
      if (typeof gamepadTick === 'function') gamepadTick(dt);
      var manifestNow = {};
      for (var manifestKey in keys) {
        manifestNow[manifestKey] = !!keys[manifestKey];
        if (keys[manifestKey] && !cargoManifestPadHeld[manifestKey]) cargoManifestKeyDown(manifestKey);
        keys[manifestKey] = false;
      }
      cargoManifestPadHeld = manifestNow;
      // The native inspector sits over the frozen mine. Only redraw the
      // world when a resize clears the canvas while the panel is open.
      if (cargoManifestOpen) cargoManifestFrame(time);
      if (_perfWatching) playPerfFrame(time, frameIntervalMs, _playPerfCPU ? performance.now() - _playPerfCPU : 0, 1);
      gameRafId = gamePaused ? 0 : demoActivity.requestFrame(loop);
      return;
    }
    cargoManifestPadHeld = {};

    if (!ledgerOpen && !gamePaused) paydirtAdvance(dt);
    // Stage 5a — advance the day/night cycle. Pure modulo wrap; pause /
    // restart logic can be layered later if we ever want it.
    if (!SUN.paused) timeOfDay += p3SkyStep(dt);
    if (timeOfDay >= 1) { timeOfDay -= 1; if (p3) p3.day++; moonPhase = (moonPhase + 0.125) % 1; }
    if (timeOfDay < 0)  timeOfDay += 1;

    // v17.84 — once the intro has settled and the world has rendered, drop into
    // the pause menu so the game waits for the player. Fires once; the world
    // still renders THIS frame (we're past the loop's top guard), then the tail
    // won't reschedule because gamePaused is now true.
    if (startInPause && !PAUSE_DISABLED && !bootPauseFired && introPhase === 'done') {
      bootPauseFired = true;
      gamePaused = true;
      playPerfPause(true, 'press resume to begin');
      if (typeof SluiceAudio !== 'undefined' && SluiceAudio.setPaused) SluiceAudio.setPaused(true);
      drillSfxActive = false; drillSfxMat = null;
      showPauseOverlay('press resume to begin');
    }
    if (terrainChunkRebuildBoostFrames > 0) terrainChunkRebuildBoostFrames--;
    if (dt > 1 / 45) fluidPerfStress = Math.min(2, fluidPerfStress + dt * 4);
    else if (dt < 1 / 55) fluidPerfStress = Math.max(0, fluidPerfStress - dt * 1.5);

    // The collection page owns input and holds the mine still while browsing.
    // Poll the controller here because the normal poll is below gameplay input.
    if (ledgerOpen) {
      if (typeof gamepadTick === 'function') gamepadTick(dt);
      var ledgerNow = {};
      for (var ledgerKey in keys) {
        ledgerNow[ledgerKey] = !!keys[ledgerKey];
        if (keys[ledgerKey] && !ledgerPadHeld[ledgerKey]) ledgerKeyDown(ledgerKey);
        keys[ledgerKey] = false;
      }
      ledgerPadHeld = ledgerNow;
      render();
      if (_perfWatching) playPerfFrame(time, frameIntervalMs, _playPerfCPU ? performance.now() - _playPerfCPU : 0, 2);
      gameRafId = gamePaused ? 0 : demoActivity.requestFrame(loop);
      return;
    }
    ledgerPadHeld = {};

    // Restart confirmation. R is always available, but requires a second
    // press so an accidental tap doesn't wipe the run.
    if (restartConfirmT > 0) {
      restartConfirmT -= dt;
      if (restartConfirmT < 0) restartConfirmT = 0;
    }
    if ((!UI_NEW || !gameOver) && (keys['r'] || keys['R'])) {
      keys['r'] = keys['R'] = false;
      if (restartConfirmT > 0) {
        // Persistent-profile model (047-save.js): R is no longer a wipe.
        // Dead -> respawn at the last docked town (death penalty applies).
        // Alive -> bailout to town with the same economics (cargo + 10% fee)
        // so a stuck rig always has an out. Dev mode keeps the old full
        // re-init (fresh world) for testing; the save survives until the
        // next autosave because dev runs don't dock-save.
        if (typeof radioMsgCut === 'function') radioMsgCut();   // prompt answered, drop the line
        if (devMode) { queueSceneLoading('Preparing your mine', init); gameRafId = demoActivity.requestFrame(loop); if (_perfWatching) playPerfFrame(time, frameIntervalMs, performance.now() - _playPerfCPU, 3); return; }
        else if (gameOver) respawnFromDeath();
        else bailoutToTown();
      } else {
        restartConfirmT = 3.0;
        // dur pins the radio line (058) to the confirm window so the
        // prompt never outlives the timer it describes.
        showMsg(gameOver ? 'Press R again to recover the rig' : 'Press R again to return to town (lose cargo and $' + salvageFee(money) + ')', true, { dur: 3.0 });
      }
    }

    // The native recovery button owns death input. Legacy death and the
    // parked win screen retain their original canvas-tap behavior.
    if ((gameWon || (gameOver && !UI_NEW)) && touch.active) {
      touch.active = false;
      if (gameOver) respawnFromDeath();
      else { queueSceneLoading('Preparing your mine', init); gameRafId = demoActivity.requestFrame(loop); if (_perfWatching) playPerfFrame(time, frameIntervalMs, performance.now() - _playPerfCPU, 3); return; }
    }

    if (introPhase !== 'done') { gameRafId = demoActivity.requestFrame(loop); if (_perfWatching) playPerfFrame(time, frameIntervalMs, performance.now() - _playPerfCPU, 3); return; }

    // Shop toggle via keyboard. [E] is the documented key (shown in the
    // proximity prompt); [P] is kept as a hidden alias for muscle memory
    // from earlier builds. Both behave identically. Disabled while the
    // credits sequence is running so a stray E doesn't pop the shop.
    // v11.12 — In UI_NEW, the shop is always-open via proximity (§15.1).
    // E/P keys remain only as a legacy fallback when UI_NEW is off.
    if (!UI_NEW && !gameWon && (keys['p'] || keys['P'] || keys['e'] || keys['E'])) {
      keys['p'] = keys['P'] = keys['e'] = keys['E'] = false;
      if (shopOpen) shopOpen = false;
      else if (atStoreCounter()) { shopOpen = true; shopScroll = 0; }
    }
    // v11.10 — Item wheel via [Q] (hold to open, release to fire). Open on
    // first detection of Q-down; cursor drives selection through mouseMove.
    if (!gameWon && UI_NEW && (keys['q'] || keys['Q']) && !itemWheel.open) {
      openItemWheel('kb');
      // Seed hover from current cursor position so the wheel isn't blank
      updateItemWheelHover(mouseCursor.x, mouseCursor.y);
    }
    // While a kb-driven wheel is open, keep hover synced to the cursor each frame
    if (itemWheel.open && itemWheel.pointerId === 'kb') {
      updateItemWheelHover(mouseCursor.x, mouseCursor.y);
    }
    // Teleporter via keyboard ('T')
    if (!gameWon && (keys['t'] || keys['T'])) {
      keys['t'] = keys['T'] = false;
      activateTeleporter();
    }
    // Rover balloons via keyboard ('B')
    if (!gameWon && (keys['b'] || keys['B'])) {
      keys['b'] = keys['B'] = false;
      activateRoverDrop();
    }
    // Bombs: [1] = small, [2] = large. Disabled while in credits.
    if (!gameWon && keys['1']) {
      keys['1'] = false;
      activateBomb('small');
    }
    if (!gameWon && keys['2']) {
      keys['2'] = false;
      activateBomb('large');
    }
    // Zoom toggle ('Z')
    if (keys['z'] || keys['Z']) {
      keys['z'] = keys['Z'] = false;
      toggleZoom();
    }
    // ESC backs out of the shop one level: store modal -> closed (animated
    // via the UI kit), board page -> store modal. Mirrors the X button.
    if (keys['Escape'] && UI_NEW && shopState !== 'closed') {
      keys['Escape'] = false;
      nsBackOrExit();
    }
    // ESC closes shop (legacy modal)
    if (keys['Escape'] && shopOpen) { keys['Escape'] = false; shopOpen = false; }

    // v13.13 — 'G' toggles the gl.finish GPU probe. Dev mode only; off by
    // default because the sync skews the measured framerate. v14.15 — this
    // probe now covers only the WebGL sky; the WebGPU smoke + water GPU
    // time shows on the always-on 'WebGPU GPU' panel line regardless of G.
    if (keys['g'] || keys['G']) {
      keys['g'] = keys['G'] = false;
      if (devMode) {
        gpuProbeEnabled = !gpuProbeEnabled;
        showMsg(gpuProbeEnabled ? 'Sky GPU probe ON — FPS reads low (gl.finish)' : 'Sky GPU probe off');
      }
    }
    // v13.14 — 'H' cycles the PERF ISO A/B isolation (dev mode only): each
    // press disables the next subsystem so the surface-GPU hog can be found
    // empirically. Read the top-left FPS at each step.
    if (keys['h'] || keys['H']) {
      keys['h'] = keys['H'] = false;
      if (devMode) {
        perfIso = (perfIso + 1) % PERF_ISO_NAMES.length;
        PERF_DISABLE_SMOKE_FLUID    = (perfIso === 1);
        PERF_DISABLE_ROCKET         = (perfIso === 2);
        PERF_DISABLE_NIGHTSKY       = (perfIso === 3);
        PERF_DISABLE_MOUNTAINS      = (perfIso === 4);
        PERF_DISABLE_CONSOLE        = (perfIso === 5);
        PERF_DISABLE_TERRAIN_CHUNKS = (perfIso === 6);
        PERF_DISABLE_WATER          = (perfIso === 7);
        showMsg('PERF ISO: ' + PERF_ISO_NAMES[perfIso]);
      }
    }
    // v23.39 — 'Shift+K' cycles the two Stage-1 smoke optimizations through their 4
    // on/off combinations (dev mode only) so each, and the pair, can be A/B'd
    // in flight. Also flippable via the gm 'perf.*' levers; state shows on the
    // overlay OPT TOGGLES row. Logs the config + outgoing perf to the console.
    if (keys['k'] || keys['K']) {
      keys['k'] = keys['K'] = false;
      if (devMode) {
        perfSmokeOptCycle = (perfSmokeOptCycle + 1) % 4;
        PERF_SMOKE_IDLE_SKIP      = (perfSmokeOptCycle === 0 || perfSmokeOptCycle === 2);
        PERF_SMOKE_OBSTACLE_DIRTY = (perfSmokeOptCycle === 0 || perfSmokeOptCycle === 1);
        showMsg('SMOKE OPT: idle-skip ' + (PERF_SMOKE_IDLE_SKIP ? 'ON' : 'OFF') +
                ' / obstacle-dirty ' + (PERF_SMOKE_OBSTACLE_DIRTY ? 'ON' : 'OFF'));
        if (typeof perfLogConfig === 'function') perfLogConfig('K toggle');
      }
    }
    // v23.40 — '[' / ']' capture the live perf stats into A/B slots (dev mode
    // only). The overlay A/B COMPARE section shows both + the B-A delta, so the
    // effect of a toggle flip is a measured number instead of an eyeball guess.
    if (keys['[']) {
      keys['['] = false;
      if (devMode && typeof perfCaptureAB === 'function') { perfCaptureAB('a'); showMsg('A/B: captured baseline A'); }
    }
    if (keys[']']) {
      keys[']'] = false;
      if (devMode && typeof perfCaptureAB === 'function') { perfCaptureAB('b'); showMsg('A/B: captured compare B'); }
    }
    // v23.41 — 'O' runs the deterministic benchmark (dev mode only): a fixed
    // 8s scripted auto-fly with windowed averages reported to the overlay +
    // console. Press again while running to abort.
    if (keys['o'] || keys['O']) {
      keys['o'] = keys['O'] = false;
      if (devMode && typeof benchStart === 'function') {
        if (benchState.running) { benchAbort(); showMsg('BENCH aborted'); }
        else if (shopState === 'closed' && !gameOver) { benchStart(); showMsg('BENCH: 8s auto-fly run — hands off'); }
        else showMsg('BENCH: close the shop first (and not while dead)');
      }
    }
    // v17.86 — 'J' toggles the jello particle-debug overlay (dev mode only):
    // bright yellow dots over every jello particle (blue = frozen), so the
    // particle cloud can be compared against the rendered gel skin.
    if (keys['j'] || keys['J']) {
      keys['j'] = keys['J'] = false;
      if (devMode && typeof JELLO_DEBUG_PARTICLES !== 'undefined') {
        JELLO_DEBUG_PARTICLES = JELLO_DEBUG_PARTICLES ? 0 : 1;
        showMsg(JELLO_DEBUG_PARTICLES ? 'Jello particle debug ON' : 'Jello particle debug off');
      }
    }
    // v25.27 — 'I' cycles the jello EDGE STYLE (dev mode only): CLASSIC (hard
    // edge) -> SOFT (chamfer + fringe) -> FUZZY (+hair coat) -> PLUSH (max
    // fuzz), so the skin treatment can be A/B'd live on a dropped pen (pairs
    // with C to drop cubes).
    if (keys['i'] || keys['I']) {
      keys['i'] = keys['I'] = false;
      if (devMode && typeof JELLO_EDGE_STYLE !== 'undefined') {
        JELLO_EDGE_STYLE = (JELLO_EDGE_STYLE + 1) % 4;
        showMsg('Jello edge: ' + ['CLASSIC (sharp)', 'SOFT fringe', 'FUZZY', 'PLUSH (max fuzz)'][JELLO_EDGE_STYLE] + ' (I cycles)');
      }
    }
    // 'M' cycles the jello solver (dev mode only): pbd (v1) -> xpbd -> fem -> pbd. The
    // whole pipeline except the constraint solve is shared, so this A/Bs them live.
    if (keys['m'] || keys['M']) {
      keys['m'] = keys['M'] = false;
      if (devMode && typeof JELLO_SOLVER !== 'undefined') {
        var _si = (JELLO_SOLVERS.indexOf(JELLO_SOLVER) + 1) % JELLO_SOLVERS.length;
        JELLO_SOLVER = JELLO_SOLVERS[_si];
        showMsg('Jello solver: ' + JELLO_SOLVER.toUpperCase() + (JELLO_SOLVER === 'pbd' ? ' (v1, old)' : ' (new)'));
      }
    }
    // 'U' cycles the jello FEEL presets (dev mode only): GLOOP (shipped v1) ->
    // TETRIS SNAP -> FIRM JIGGLE -> BOUNCY GUM -> LIVE PUDDING. Named lever
    // bundles aimed at the snappy real-time soft-body feel (see JELLO_FEELS in
    // 340-jello.js); pairs with 'C' (drop cubes) + 'V' (clear) + the L panel
    // for fine-tuning the winner.
    if (keys['u'] || keys['U']) {
      keys['u'] = keys['U'] = false;
      if (devMode && typeof jelloCycleFeel === 'function') {
        showMsg('Jello feel: ' + jelloCycleFeel() + ' (U cycles)');
      }
    }
    // 'N' force-cycles the weather mood (dev mode only): clear → fair → cloudy →
    // overcast → precip → storm → (locks; auto resumes when it wraps past storm).
    // Lets the whole weather system be A/B'd live without waiting on the sim.
    if (keys['n'] || keys['N']) {
      keys['n'] = keys['N'] = false;
      if (devMode && typeof weatherCycleMood === 'function') {
        weatherCycleMood();
        showMsg('Weather: ' + weatherMoodName());
      }
    }
    // 'C' (dev, v25.16): drop ONE tile-sized cube in a RANDOM colour near the
    // rig (jelloDevSpawnOne: falls in from overhead when there's room, else
    // pops into an open pocket beside the rig; no pen, works in any tunnel). The old
    // walled-pen SHAPE-SET drop (jelloDevSpawnTiles, v24.123-v25.15) is off the
    // key; it still serves the headless harness via __jello.spawn. 'V' clears
    // all bodies + lifts any standing harness pen. Gated on ENABLE_JELLO so a
    // flag-off dev boot says WHY nothing dropped instead of silently building
    // invisible ghost bodies (update + draw are flag-gated, the key was not).
    if (keys['c'] || keys['C']) {
      keys['c'] = keys['C'] = false;
      if (devMode && ENABLE_JELLO) {
        showMsg(jelloDevSpawnOne() ? 'Jello cube dropped (C for another, V clears)'
                                   : 'No room for a cube (rig is boxed in)');
      }
      else if (devMode) showMsg('Jello is disabled (boot with ?jello=1)');
      // Normal play: 'C' opens the MINERAL LEDGER (295-collection-ledger.js).
      else if (typeof ledgerToggle === 'function') ledgerToggle();
    }
    if (keys['v'] || keys['V']) {
      keys['v'] = keys['V'] = false;
      if (devMode) {
        resetJello();
        if (typeof jelloDevArenaClear === 'function') jelloDevArenaClear();
        showMsg('Jello + test pen cleared');
      }
    }
    // v24.122 — 'X' cycles the WATER DEBUG kit (dev mode only): overlay
    // watch mode first, then ONE firecracker suspect disabled per press
    // (sleep, idle-skip, fixed dt, brake, sweep), then the dt-spike
    // injector, then off. Same levers as the gm water.DBG_* group, so the
    // L panel tracks it; see waterDbgCycle in 070-collision-liquids.js.
    if (keys['x'] || keys['X']) {
      keys['x'] = keys['X'] = false;
      if (devMode && typeof waterDbgCycle === 'function') {
        showMsg(waterDbgCycle());
      }
    }
    // v14.17 — 'L' toggles the GM TUNING panel (dev mode only): a DOM overlay
    // of live sliders for every GM_LEVERS entry. Built lazily on first use by
    // gmTuningPanelToggle() (see the GM TUNING PANEL section). Wrapped in a
    // guard so a missing facade can never break the input loop.
    if (keys['l'] || keys['L']) {
      keys['l'] = keys['L'] = false;
      if (devMode && typeof gmTuningPanelToggle === 'function') {
        gmTuningPanelToggle();
      }
    }
    if (devMode && !gameOver) devRestock();

    // The doors start to open on approach. Entry requires landing.
    if (UI_NEW && !gameOver && !gameWon) {
      var nearDoor = playerNearShopDoor();
      if (nearDoor) shopDoorT = Math.min(1, shopDoorT + dt / 0.35);
      else          shopDoorT = Math.max(0, shopDoorT - dt / 0.45);
      // v15.1 — warm doorway light-spill ramp (drawShopDoorGlow).
      if (playerInShopEntryArea()) shopGlowT = Math.min(1, shopGlowT + dt / 0.22);
      else                         shopGlowT = Math.max(0, shopGlowT - dt / 0.32);
      var pressEnter = !!(keys['Enter'] || keys['e'] || keys['E']);
      if (shopState === 'closed' && pressEnter && atStoreCounter() && !(watchRun&&(watchRun.fighting||watchRun.close&&watchRun.near<65)&&(keys.e||keys.E))) {
        enterShopFloor();
        if(p3Pane){gameRafId=demoActivity.requestFrame(loop);return;}
      }
      if (shopState !== 'closed') shopEnterT = Math.min(1, shopEnterT + dt / 0.3);
      else if (shopEnterT > 0)    shopEnterT = Math.max(0, shopEnterT - dt / 0.2);
    }
    // v11.34 / v23.27 — hide DOM-layered effect canvases whenever a
    // fullscreen UI element covers the playfield: shop, death screen, or
    // win screen. This includes the live WebGPU liquid canvas as well as
    // the older WebGL fallback.
    syncDomEffectLayerVisibility();

    // The game's own systems take at most 0.05 s at a time and used to drop
    // the rest. A longer frame runs them in slices, and the water, which
    // steps on its own clock, gets the whole frame at the end.
    var frameTime = dt, slices = Math.max(1, Math.ceil(dt / 0.05 - 1e-6));
    dt = frameTime / slices;
    var _t0 = performance.now();
    for (var slice = 0; slice < slices; slice++) {
    softPlayTick(dt);
    update(dt);
    if (typeof hollowsTick === 'function') hollowsTick(dt);
    if (typeof watershedTick === 'function') watershedTick(dt);
    if (typeof p3Tick === 'function') p3Tick(dt);
    var _t1 = performance.now();
    if (UI_NEW && gameOver) { finishDeathFrame(time,frameIntervalMs,_playPerfCPU); return; }
    try { watchTick(dt); updateCombat(dt); } catch (e) { if (!window.__combatErr) { window.__combatErr = String(e) + '\n' + (e.stack||''); console.error('updateCombat threw:', e); } }
    if (UI_NEW && gameOver) { finishDeathFrame(time,frameIntervalMs,_playPerfCPU); return; }
    try { saveTick(dt); } catch (e) { if (!window.__saveErr) { window.__saveErr = String(e) + '\n' + (e.stack||''); console.error('saveTick threw:', e); } }
    // Optional systems land as their fragments ship; typeof-guarded so the
    // loop never depends on them: NMZ obstacle course (087), onboarding radio
    // (057), general radio messages (058), gamepad bridge (055).
    try { if (typeof nmzCourseTick === 'function') nmzCourseTick(dt); } catch (e) { if (!window.__courseErr) { window.__courseErr = String(e) + '\n' + (e.stack||''); console.error('nmzCourseTick threw:', e); } }
    if (UI_NEW && gameOver) { finishDeathFrame(time,frameIntervalMs,_playPerfCPU); return; }
    try { if (typeof onboardingTick === 'function') onboardingTick(dt); } catch (e) { if (!window.__onboardErr) { window.__onboardErr = String(e) + '\n' + (e.stack||''); console.error('onboardingTick threw:', e); } }
    try { if (typeof radioMsgTick === 'function') radioMsgTick(dt); } catch (e) { if (!window.__radioErr) { window.__radioErr = String(e) + '\n' + (e.stack||''); console.error('radioMsgTick threw:', e); } }
    try { if (typeof gamepadTick === 'function') gamepadTick(dt); } catch (e) { if (!window.__padErr) { window.__padErr = String(e) + '\n' + (e.stack||''); console.error('gamepadTick threw:', e); } }
    if (typeof birdsUpdate === 'function') birdsUpdate(dt);   // ambient surface birds (205-birds.js); early-outs to zero cost when no flock is near
    if (typeof surfaceTurtleUpdate === 'function') surfaceTurtleUpdate(dt);
    // Tick the on-screen toast message timer in the loop (not inside update)
    // so it keeps counting down even while the shop is open or the game is
    // over. Otherwise "Small charge stocked!" sticks on screen for as long
    // as the player browses the shop.
    if (msgTimer > 0) {
      msgTimer -= dt;
      if (msgTimer < 0) msgTimer = 0;
    }
    // Damage flash decays continuously regardless of game state
    if (damageFlashT > 0) {
      damageFlashT -= dt * 1.4;
      if (damageFlashT < 0) damageFlashT = 0;
    }
    updateZoomLerp(dt);
    updateCamera();
    // Real active time, independent of frame rate and physics catch-up.
    if (slice === 0) miningTick(Math.min(0.1, frameIntervalMs / 1000));
    perfMark('update.aux', _t1);

    // Always integrate the visual systems even if update() bailed early
    // (e.g. while drilling holds the player still, or the shop is open).
    // Smoke must run after camera/zoom updates because the GL smoke domain
    // maps world coordinates through the same camera that render() will use.
    var _t2 = performance.now();
    var _ts;
    _ts = performance.now(); updateSurfaceWind(dt);        perfMark('update.wind',     _ts);
    _ts = performance.now(); try { updateGrassWind(dt); } catch (e) { if (!window.__grassWindErr) { window.__grassWindErr = String(e) + '\n' + (e.stack||''); console.error('updateGrassWind threw:', e); } } perfMark('update.grassWind', _ts);
    _ts = performance.now(); try { treesUpdate(dt); } catch (e) { if (!window.__treesErr) { window.__treesErr = String(e) + '\n' + (e.stack||''); console.error('treesUpdate threw:', e); } } perfMark('update.trees', _ts);
    _ts = performance.now(); if (typeof surfaceBouldersUpdate === 'function') surfaceBouldersUpdate(dt); perfMark('update.boulders', _ts);
    _ts = performance.now(); try { updateWeather(dt); } catch (e) { if (!window.__weatherErr) { window.__weatherErr = String(e) + '\n' + (e.stack||''); console.error('updateWeather threw:', e); } } perfMark('update.weather', _ts);
    _ts = performance.now();
    try { if (!bathMode && slice === slices - 1) updateSmoke(frameTime); } catch (e) { if (!window.__smokeErr) { window.__smokeErr = String(e) + '\n' + (e.stack||''); console.error('updateSmoke threw:', e); } }
    perfMark('update.smoke', _ts);
    // Plume intensity is now current, so the voice and drawn flame agree
    // on the first firing frame as well as the first released frame.
    _ts = performance.now(); if (typeof audioUpdate === 'function') audioUpdate(dt); perfMark('update.audio', _ts);
    var _t3 = performance.now();
    _ts = performance.now(); playerFxTick(); updateDrillAnim(dt);          perfMark('update.drillAnim', _ts);
    _ts = performance.now(); updateExplosions(dt);         perfMark('update.explosions', _ts);
    _ts = performance.now(); try { updateMineFx(dt); } catch (e) {} perfMark('update.mineFx', _ts);
    _ts = performance.now(); updateLiveBombs(dt);          perfMark('update.liveBombs', _ts);
    if (UI_NEW && gameOver) { finishDeathFrame(time,frameIntervalMs,_playPerfCPU); return; }
    _ts = performance.now();
    var _bathPart = performance.now(); liquidToolSync(); perfMark('bath.syncReadback', _bathPart);
    _bathPart = performance.now(); mineralLiquidTick(dt); perfMark('bath.streaming', _bathPart);
    _bathPart = performance.now(); castTick(dt); perfMark('update.iron', _bathPart);
    _bathPart = performance.now(); siphonTick(dt); p3JetTick(dt); p4FanTick(dt); perfMark('bath.scoop', _bathPart);
    if (!gameOver && !gameWon) {
      _bathPart = performance.now(); skySlimeTick(dt); perfMark('bath.visitors', _bathPart);
      _bathPart = performance.now(); bathGuestTick(dt); perfMark('bath.guests', _bathPart);
    }
    _bathPart = performance.now(); siphonAudioTick(dt); perfMark('bath.audio', _bathPart);
    perfMark('update.bathhouse', _ts);
    _ts = performance.now(); try { updateSurfacePondStreaming(); } catch (e) {} perfMark('update.pondStream', _ts);
    _ts = performance.now(); try { if (ENABLE_JELLO && typeof slimeNpcTick === 'function') slimeNpcTick(dt); } catch (e) { if (!window.__slimeNpcErr) { window.__slimeNpcErr = String(e) + '\n' + (e.stack || ''); console.error('slimeNpcTick threw:', e); } } perfMark('update.slimeNpc', _ts);
    _ts = performance.now(); surfaceSlimeTick(dt); perfMark('update.residents', _ts);
    _ts = performance.now(); if (ENABLE_JELLO) { steadyNewBodies(); updateJello(dt); } perfMark('update.jello', _ts);
    // Fluid and drawing use this frame's same interpolated outer skin.
    _ts = performance.now(); surfaceSlimeBuildFluidGuests(); perfMark('update.fluidSkin', _ts);
    _ts = performance.now(); updateParticleRain(dt);       perfMark('update.rain', _ts);
    if (devMode || devWaterHeld) devControlsTick(dt);
    }
    dt = frameTime;
    _ts = performance.now(); updateLiquids(dt);            perfMark('update.liquids', _ts);
    _ts = performance.now(); slimeAudioUpdate(dt); perfMark('update.slimeAudio', _ts);
    var _t4 = performance.now();
    // v11.80 — render PERF_STRESS times so the true frame cost surfaces past
    // a vsync cap. Default 1 = normal; ?stress=N multiplies it.
    for (var _sk = 0; _sk < PERF_STRESS; _sk++) render();
    gpuGateMark();
    var _t5 = performance.now();
    perfRecord('update.main', _t1 - _t0);
    perfRecord('render.total', _t5 - _t4);
    perfDecayIdleBuckets();

    // Async WebGPU queue completion latency. The callback can also be
    // delayed by the browser or main thread; it is not a GPU execution timer.
    // Queue completion waits are omitted from the live panel. Timestamp samples
    // are asynchronous and do not serialize each gameplay callback.

    // Perf metrics (smoothed via rolling window)
    perfUpdateMs = perfUpdateMs * 0.9 + (_t1 - _t0) * 0.1;
    perfSmokeMs  = perfSmokeMs  * 0.9 + (_t3 - _t2) * 0.1;
    perfRenderMs = perfRenderMs * 0.9 + (_t5 - _t4) * 0.1;
    perfFrameMs  = perfFrameMs  * 0.9 + (_t5 - _t0) * 0.1;
    if (_t5 >= perfDisplayCheckAt) {
      perfDisplayCheckAt = _t5 + 1000;
      var _ps = window.screen;
      perfObserveDisplay([_ps.width, _ps.height, _ps.availLeft, _ps.availTop, window.devicePixelRatio].join(','));
    }
    perfPushFrame(_t5 - _t0, frameIntervalMs);
    perfChunkRebuilds = terrainChunkRebuildsThisFrame;
    if (!gamePaused) sampleFrameRate(_t5);
    // v14.21 — hitch capture. A hitch is a frame well past the smoothed CPU
    // cost; record the worst one and a top-6 raw-bucket snapshot so the
    // overlay can attribute it. Replace the stored hitch when a worse one
    // arrives, or when the current record is older than 10s.
    var ft = _t5 - _t0;
    simLastCpuMs = ft;
    saveJobStep();
    phoneEaseTick(frameIntervalMs, ft);
    var _hT = Math.max(perfFrameMs * 1.6, perfFrameMs + 4);   // hitch threshold
    if (ft > _hT && (ft > perfHitch.ms || (_t5 - perfHitch.at) > 10000)) {
      perfHitch.ms = ft; perfHitch.at = _t5;
      perfHitch.buckets = perfSnapshotRaw();
    }
    // Benchmark arrival intervals, including time waiting for graphics or
    // scheduling. CPU submission time does not describe visible frame pacing.
    // The benchmark also drives scripted flight while a run is active.
    if (typeof benchTick === 'function') benchTick(frameIntervalMs, frameIntervalMs / 1000);
    if (_perfWatching) playPerfFrame(time, frameIntervalMs, _playPerfCPU ? performance.now() - _playPerfCPU : 0);

    // v17.84 — never reschedule while paused (covers the boot pause, which sets
    // gamePaused mid-frame after the top guard has already passed).
    gameRafId = gamePaused || mobileLandscapeBlocked ? 0 : demoActivity.requestFrame(loop);
  }

  /* ---- Boot ---- */
  window.addEventListener('error', function (e) {
    if (!window.__bootErr) window.__bootErr = (e.message || '') + ' @ ' + (e.filename || '') + ':' + (e.lineno || '') + ':' + (e.colno || '');
    try { console.error('GM error:', e.message, 'at', (e.filename || '?') + ':' + (e.lineno || '?')); } catch (_) {}
  });
  // v10.68 — sun panel removed. Values locked in the SUN object up
  // top; tweak there if you need to.

  try {
    resize();
    window.addEventListener('resize', resize);
    // Browser chrome and safe-area changes can resize the stage without
    // firing a window resize. Use the final content box, never a device guess.
    if (isMobile && window.ResizeObserver) {
      var stageObserver = new ResizeObserver(function () {
        var box = canvas.parentElement;
        if (box.clientWidth !== viewW || box.clientHeight !== viewH) resize();
      });
      stageObserver.observe(canvas.parentElement);
    }
    setupInput();
    // v14.30 — ?cpuwater=1 forces the CPU water even on HTTPS, so the
    // WebGPU-vs-CPU water A/B can be flipped on one device via the URL.
    loadingTask('water', 'running', 'Creating the water backend and running its startup checks.');
    liquidWGPU = createWaterGPU();
    hearthFirePrepare();
    // Both smoke fields borrow the water's GPUDevice (one for the game).
    // Phones keep WebGL here unless ?gpusmoke=1 asks for the shared device.
    smokeWGPU = (USE_WEBGPU_SMOKE && (!isMobile || /[?&]gpusmoke=1(?:&|$)/i.test(location.search)) && window.SmokeWGPU && liquidWGPU) ? window.SmokeWGPU.create({ liquid: liquidWGPU }) : null;
    backdropGPU = backdropGPUCreate(liquidWGPU);
    // The staged WebGPU jello port is dormant; CPU slimes remain live. Its
    // hardware diagnostic belongs in developer sessions or an explicit
    // ?jellogpucheck=1 boot, instead of compiling and testing on every visit.
    var _wantWGPUJello = USE_WEBGPU_JELLO || devMode ||
      /[?&]jellogpucheck=1(?:&|$)/i.test((window.location && window.location.search) || '');
    jelloWGPU = (_wantWGPUJello && window.JelloWGPU && liquidWGPU) ? window.JelloWGPU.create({ liquid: liquidWGPU }) : null;
