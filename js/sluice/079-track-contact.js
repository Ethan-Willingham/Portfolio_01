  /* ---- Tread contact with loose grains ---- */
  // A local cross section of the *current* solver particles. The weather
  // landing map can be several readbacks old and includes airborne flakes
  // as soon as they land. Never use it as a platform for the rig.
  var trackCols = 21, trackRows = 256, trackPitch = 3, trackStep = 2;
  var trackBins = trackCols * trackRows;
  var trackTop = new Float32Array(trackBins), trackBottom = new Float32Array(trackBins);
  var trackMass = new Uint16Array(trackBins), trackSand = new Uint16Array(trackBins);
  var trackY = new Float32Array(trackCols), trackBase = new Float32Array(trackCols);
  var trackMix = new Float32Array(trackCols), trackCount = new Float32Array(trackCols);
  var trackBed = { y: 0, slope: 0, depth: 0, load: 0, sand: 0, plow: 0, sink: 0 };
  var trackGrainsNear = false, trackReach = 0;
  // A column of powder has no bank to either side to accept the material
  // displaced by the shoe. Measure that case separately from bearing load:
  // the grains can still be moving too fast to support the tracks.
  var trackShaftX = 0;

  // The nose piles up a lip while the rear runs in a rut. Measure the
  // bank across a wider patch, tapering the outer samples. Only the
  // strips under the belt itself can establish contact or carry load.
  function snowBankGrade(mid, left, feet) {
    var w = 0, wx = 0, wy = 0, wxx = 0, wxy = 0;
    for (var side = -1; side <= 1; side += 2) {
      var last = feet;
      for (var c = (trackCols >> 1) + (side > 0 ? 1 : 0); c > 0 && c < trackCols - 1; c += side) {
        var dx = left + (c + .5) * trackPitch - mid;
        var weight = Math.min(1, (26 - Math.abs(dx)) / 8);
        if (weight <= 0) break;
        var y = Math.max(trackY[c], Math.min(trackY[c - 1], trackY[c + 1]) - 2);
        if (Math.abs(y - last) > 8) break;
        last = y;
        var dy = y - feet;
        w += weight; wx += weight * dx; wy += weight * dy;
        wxx += weight * dx * dx; wxy += weight * dx * dy;
      }
    }
    // A short patch under one roller supplies very little pitching torque.
    return (w * wxy - wx * wy) / Math.max(3200, w * wxx - wx * wx);
  }

  // A charge uses a narrower footprint and never changes the flag
  // that asks the grain solver for more frequent rig contact samples.
  function trackProbe(feet, travel, chargeX) {
    var rig = chargeX === undefined;
    if (rig) trackGrainsNear = false;
    if (!liquidCount || !snow.active || bathMode || lunarActive) return null;
    var mid = rig ? player.x + PLAYER_W * .5 : chargeX;
    var shaft = (Math.floor(mid / TILE) + .5) * TILE;
    var confined = rig && feet > SKY_ROWS * TILE &&
      liquidWorldSolidAt(shaft - TILE * .5 - 1, feet - 1) &&
      liquidWorldSolidAt(shaft + TILE * .5 + 1, feet - 1);
    var powder = 0, patchEnd = feet + 6 + Math.max(0, travel);
    var left = (Math.floor(mid / trackPitch) - (trackCols >> 1)) * trackPitch;
    var top = Math.floor((feet - 18) / trackStep) * trackStep;
    var right = left + trackPitch * trackCols, bottom = top + trackRows * trackStep;
    var count = 0, nearest = Infinity;
    trackMass.fill(0); trackSand.fill(0);
    for (var i = 0; i < liquidCount; i++) {
      if (liquidType[i] !== 5) continue;
      var x = liquidX[i], y = liquidY[i];
      if (x < left || x >= right || y < top || y >= bottom) continue;
      if (confined && Math.abs(x - shaft) < TILE * .5 && y <= patchEnd &&
          liquidOrigin[i] !== SAND_ORIGIN) powder++;
      // Fast loose spray has no bearing strength. A slow but disconnected
      // cloud still has to pass the contact test below.
      if (Math.abs(liquidVY[i]) > 58) continue;
      var k = Math.floor((x - left) / trackPitch) * trackRows + Math.floor((y - top) / trackStep);
      if (!trackMass[k]) trackTop[k] = trackBottom[k] = y;
      else {
        if (y < trackTop[k]) trackTop[k] = y;
        if (y > trackBottom[k]) trackBottom[k] = y;
      }
      trackMass[k]++;
      if (liquidOrigin[i] === SAND_ORIGIN) trackSand[k]++;
      if (y < nearest) nearest = y;
      count++;
    }
    if (rig) trackShaftX = powder >= 36 ? shaft : 0;
    if (count < 10 || nearest > feet + Math.max(0, travel) + 50) return null;
    if (rig) trackGrainsNear = true;
    // The CPU grid resolves a wider particle ring than the GPU grain
    // solver. Account for its spacing at both the ground and the tread.
    var grid = !(liquidWGPU && liquidWGPU.simActive);
    var radius = grid ? LIQUID_CELL * LIQUID_PDELTA * .85 : snowContactRadius();
    var reach = grid ? LIQUID_CELL * 1.2 : radius * 3.35;
    var rootGap = grid ? LIQUID_CELL : 2 * radius;
    // Follow contacts upwards from the nearest actual floor in each strip.
    // A break in the stack, a mined tile or a floating raft cuts the load
    // path. No stored height, invisible floor or persistent track spline.
    var loaded = 0;
    for (var c = 0; c < trackCols; c++) {
      x = left + (c + .5) * trackPitch;
      var floor = Math.floor((feet + 1) / TILE) * TILE;
      if (floor < feet - 1) floor += TILE;
      while (floor < bottom && !liquidWorldSolidAt(x, floor + .1)) {
        var tile = tileAt(floor / TILE, Math.floor(x / TILE));
        if (tile && (tile.bore || tile.pondBasin)) {
          // A partially cut block or curved bank can support the stack
          // partway through a tile. Scan only the exceptional tile.
          var end = floor + TILE;
          do { floor++; } while (floor < end && !liquidWorldSolidAt(x, floor + .1));
          if (floor < end) break;
        } else floor += TILE;
      }
      trackBase[c] = trackY[c] = floor;
      trackCount[c] = trackMix[c] = 0;
      if (floor >= bottom) continue;
      var edge = floor, n = 0, sand = 0, mass = 0;
      for (var r = Math.floor((floor - top - .01) / trackStep); r >= 0; r--) {
        k = c * trackRows + r;
        if (!trackMass[k] || trackBottom[k] >= floor) continue;
        if (edge - trackBottom[k] > (mass ? reach : rootGap)) break;
        edge = trackTop[k]; mass += trackMass[k];
        // The upper few layers set traction, even over a different base.
        sand = sand * .6 + trackSand[k]; n = n * .6 + trackMass[k];
      }
      // Lone dots, thin vertical strings and single layers yield completely.
      if (mass < 3 || mass < (floor - edge) * .79) continue;
      trackY[c] = edge - radius;
      trackCount[c] = mass;
      trackMix[c] = sand / n;
      loaded++;
    }
    if (loaded < 2) return null;

    // Weighted least-squares plane under the track. Include bare ground at
    // the foot of a slope, but never average down into a hole or across a
    // wall. A single tall grain column cannot hoist the hull by itself.
    var w = 0, wx = 0, wy = 0, wxx = 0, wxy = 0, load = 0, grit = 0, depth = 0;
    var grains = 0, nose = 0, noseWeight = 0;
    var forward = rig && player.vx < 0 ? -1 : 1;
    var shoeSlope = rig ? Math.tan(player.bodyTiltRender || 0) : 0;
    var halfWidth = rig ? (grid ? 13.5 : 11.5) : 7.5;
    for (c = 1; c < trackCols - 1; c++) {
      var dx = left + (c + .5) * trackPitch - mid;
      var weight = Math.max(0, Math.min(1, (halfWidth - Math.abs(dx)) / 4));
      if (!weight) continue;
      var support = Math.max(trackY[c], Math.min(trackY[c - 1], trackY[c + 1]) - 2);
      if (support > feet + Math.max(0, travel) + 10) continue;
      var thick = Math.max(0, trackBase[c] - support);
      var share = weight * Math.min(1, thick / 7);
      // The flat underside of rigContactHull is two local pixels above
      // the tile box. Leave a little more sink in snow than in sand.
      var sink = grid ? -.8 - .2 * trackMix[c] : 1.85 - .55 * trackMix[c];
      var height = thick ? Math.min(trackBase[c], support + sink) : trackBase[c];
      var dy = Math.max(-12, height - feet);
      w += weight; wx += weight * dx; wy += weight * dy;
      wxx += weight * dx * dx; wxy += weight * dx * dy;
      load += share; grit += share * trackMix[c]; depth += weight * thick;
      grains += weight * trackCount[c];
      // Measure the material the leading links actually have to part.
      // A clean strip or a downhill run costs less than an untouched face.
      var front = weight * Math.max(0, dx * forward);
      var bite = feet - support + shoeSlope * dx - 1.85;
      nose += front * (1 - trackMix[c]) * Math.max(0, Math.min(7, bite));
      noseWeight += front;
    }
    if (load < .72 || w < 2.1) return null;
    var slope = (w * wxy - wx * wy) / Math.max(1, w * wxx - wx * wx);
    slope = Math.max(-.62, Math.min(.62, slope));
    trackBed.y = feet + (wy - slope * wx) / w;
    trackBed.slope = slope;
    trackBed.load = Math.min(1, load / 5);
    trackBed.sand = grit / load;
    trackBed.depth = depth / w;
    // A pad of snow has finite pore space. Estimate it from the number
    // of connected grains under the belt and the thickness they occupy.
    // With the pores closed, the next pass bears on the compacted bed.
    // A resting rig must never consume the same clearance every frame.
    var snowShare = rig ? trackBed.load * (1 - trackBed.sand) : 0;
    // As snow crystals yield, the same area holds more grains. The
    // CPU grid keeps its fixed particle spacing.
    var capacity = grid ? .76 : .76 + .05 * snowShare;
    var crushable = Math.max(0, (depth - grains / (trackPitch * capacity)) / w);
    var loose = Math.min(1, crushable / 5);
    var advance = rig ? Math.min(1, Math.abs(player.vx) / 110) : 0;
    // The wider CPU ring and the phone's coarser grain steps already
    // displace more powder than the finer desktop contact solve.
    // Sand rearranges at the surface, with little room for compression.
    // Loose snow can close pores throughout the depth of the footprint.
    var sandShare = rig ? trackBed.load * trackBed.sand : 0;
    var settle = sandShare * Math.min(.72, trackBed.depth * .055);
    var pack = snowShare * Math.min(4.7, trackBed.depth * .24, crushable);
    trackBed.sink = advance * (pack * (grid ? .26 : isMobile ? .67 : .88) +
      settle * (grid ? .45 : 1));
    if (snowShare) {
      var grade = snowBankGrade(mid, left, feet);
      // Discount only a measured lip at the leading roller, bounded
      // by how much the passing tracks can compress this bed.
      var lip = Math.max(0, (grade - slope) * forward);
      grade += forward * Math.min(lip * .14, trackBed.sink / 64);
      grade *= Math.min(1, trackBed.depth / 11);
      trackBed.slope += (Math.max(-.42, Math.min(.42, grade)) - slope) * (1 - trackBed.sand);
    }
    trackBed.plow = snowShare * Math.min(1, trackBed.depth / 17) *
      (.36 + .36 * loose + .67 * nose / Math.max(1, 7 * noseWeight));
    // Pressure can spread along a connected bank. Stop at a gap, rock
    // face or drop instead of reaching a second pile across a shaft.
    if (rig) {
      trackReach = 0;
      for (var j = (trackCols >> 1) + 2 * forward; j >= 0 && j < trackCols; j += forward) {
        var ahead = left + (j + .5) * trackPitch - mid;
        var level = feet + shoeSlope * ahead;
        if (trackCount[j] < 3 || trackY[j] > level + 6 || trackBase[j] < level - 4) break;
        trackReach = Math.min(17, Math.max(0, Math.abs(ahead) + trackPitch * .5 - 8.7));
      }
    }
    return trackBed;
  }

  function releaseTracks() {
    trackShaftX = 0;
    player.softLoad = player.softImpact = player.softPlow = player.softSlope = player.softSand = player.softCompression = 0;
  }

  // Solve only inward motion. On a convex crest the ground falls away
  // faster than gravity can follow, so the outgoing tangent becomes flight.
  // Penetration recovery never adds launch velocity or crosses a ceiling.
  function resolveTrackContact(dt, ny, drillDown, drive) {
    var oldLoad = player.softLoad, oldSlope = player.softSlope, feet = player.y + PLAYER_H;
    releaseTracks();
    if (player.thrusting || player.onJello || playerInMiningPose() || player.waterFrac > .36) return false;
    var bed = trackProbe(feet, ny - player.y);
    // After touchdown, Down presses through one continuous column. Without
    // drag the tracks hit the landing threshold again every few layers as
    // the grains under them move. Leave the incoming fall and jets alone.
    if (drillDown && trackShaftX && !player.divePower && player.vy > 0 &&
        (oldLoad || player.vy < 160 || (bed && feet > bed.y + 1))) {
      player.vy /= 1 + 8 * dt;
      return false;
    }
    // Catch a dive once at the top. A held Down can then push
    // through the whole pile without re-landing on buried layers.
    if (!bed || (drillDown && (oldLoad || feet > bed.y + 1 || player.vy < 160))) return false;
    var powder = 1 - bed.sand;
    var slope = bed.slope;
    if (slope * player.vx < 0) slope -= Math.sign(slope) * Math.min(Math.abs(slope), bed.sand * bed.sink / 15);
    // On recontact blend from the current pose, even if the tracks
    // unloaded for a few frames. Nothing carries weight across a gap.
    if (oldLoad || (powder && player.softCoast)) {
      var previous = oldLoad ? oldSlope : Math.tan(player.bodyTiltRender || 0);
      slope += (previous - slope) * Math.exp(-(38 - 19 * powder) * dt);
    }
    // Contact begins at the loose surface. The normal force arrests
    // motion gradually through the yielding layer, keeping traction
    // while sinking. Past a crest the tracks are free immediately.
    if (ny + PLAYER_H < bed.y - (oldLoad ? .55 + 1.45 * powder : 0)) return false;
    var bearing = bed.y + bed.sink;
    var give = Math.min(bed.sink, Math.max(0, bearing - feet)) / (.042 + dt);
    var closing = player.vy - slope * player.vx - give;
    if (!oldLoad && player.vy < -12 && !player.onGround && closing < 0) return false;
    // Absorb an impact over a finite crush distance rather than snapping
    // a fast fall onto the first grain. Keep the solve unilateral at rest.
    // The yielding surface can only redirect so much speed in one
    // tick. Even a very steep single clump cannot launch a heavy rig.
    var impulse = Math.min(Math.max(0, closing), Math.max(0, player.vy) + 2600 * dt) / (1 + slope * slope);
    var crush = Math.min(bed.depth * .42, impulse * (.012 - .005 * bed.sand));
    var rise = (46 + Math.abs(player.vx) * .78) * dt;
    var y = Math.max(player.y - rise, Math.min(ny, bearing + crush - PLAYER_H));
    var speed = player.vy;
    var vy = Math.max(speed - impulse, Math.min(speed, slope * player.vx + give));
    if (powder && (oldLoad || player.onGround || speed <= 80)) {
      // Critically damped suspension, integrated implicitly at the new
      // track position. Support balances gravity at rest. A sustained
      // slope carries the chassis uphill. A short bump compresses the
      // powder instead of snapping the hull to a new height.
      var rate = 23, k = rate * dt;
      var gap = bed.y + .58 * bed.sink - feet;
      var rideVy = (speed - flyTune.gravity * dt + k * (rate * gap + 1.5 * slope * player.vx)) /
        ((1 + k) * (1 + k));
      // The bed can push up but cannot pull us down over a crest.
      rideVy = Math.min(speed, Math.max(rideVy, Math.min(0, speed) - 1500 * dt));
      impulse += (speed - rideVy - impulse) * powder;
      vy += (rideVy - vy) * powder;
      y += (player.y + rideVy * dt - y) * powder;
    }
    if (solidAt(player.x, y, PLAYER_W, PLAYER_H)) {
      if (y >= player.y) return false;
      // A low tunnel can take only part of the suspension travel.
      var blocked = y, clear = player.y;
      for (var j = 0; j < 6; j++) {
        var trial = (blocked + clear) * .5;
        if (solidAt(player.x, trial, PLAYER_W, PLAYER_H)) blocked = trial;
        else clear = trial;
      }
      y = clear;
      vy = 0;
    }
    // Static brake holds a parked crawler. A moving one trades horizontal
    // momentum for height; a crushing landing dissipates most lateral kick.
    if (drive || Math.abs(player.vx) > .5) {
      player.vx += slope * Math.min(impulse, Math.abs(player.vx) + 22);
    }
    player.vy = vy;
    player.y = y;
    player.softSlope = slope;
    player.softLoad = bed.load;
    player.softSand = bed.sand;
    player.softPlow = bed.plow;
    // Only a closing impact loads both ends of the belt at once.
    // Distribute the impulse across this frame's grain steps.
    if (!oldLoad && speed > 70 && dt > 0)
      player.softImpact = bed.load * Math.min(52, Math.max(0, closing - 60) * .12) / dt;
    player.softCompression = Math.min(1, .13 + Math.max(0, y + PLAYER_H - bed.y) * .32 + Math.max(0, closing - flyTune.gravity * dt) / 210);
    if (!player.onGround && speed > 80) {
      var padding = Math.min(.87, bed.depth * (.031 - bed.sand * .014)) * bed.load;
      recordLandingImpact(speed, bed.y, bed.sand > .5 ? 'sand' : 'snow', padding);
      landingDamage(speed, bed.y, padding, true);
    }
    return true;
  }

  // Powered links slip against a resisting face. The wheels and the
  // shear on the grains use the same speed, including when reversing.
  function treadSlip() {
    var drive = (player.lastMoveR ? 1 : 0) - (player.lastMoveL ? 1 : 0);
    return drive * player.vx > 0 ? 1 + .22 * (player.softPlow || 0) : 1;
  }

  // Two contact points in world space. Use actual travel direction
  // through braking and reversals. Rear links shear the surface. Front
  // links load the bed in proportion to the resistance felt by the rig.
  var treadContact = new Float32Array(4), treadPressure = new Float32Array(4);
  function treadContactUpdate() {
    var speed = player.softLoad * player.vx * treadSlip();
    var impact = player.softImpact || 0;
    player.softImpact = 0;
    if (!(player.softLoad > 0) || (!(Math.abs(speed) > 8) && !impact) || !player.onGround ||
        gameOver || gameWon || bathMode || playerInMiningPose()) {
      treadContact[2] = treadContact[3] = treadPressure[2] = treadPressure[3] = 0;
      return;
    }
    if (Math.abs(speed) < 8) speed = 0;
    var hull = rigContactHull(), rear = speed * player.dir > 0 ? hull.n - 1 : hull.n - 2;
    var front = rear === hull.n - 1 ? hull.n - 2 : hull.n - 1;
    var tilt = player.bodyTiltRender;
    treadPressure[0] = hull.x[front]; treadPressure[1] = hull.y[front];
    // The flatter nose stays in contact for more of the pass. Limit
    // the extra shove so it rolls a low ridge ahead of the roller.
    treadPressure[2] = Math.min(1, .45 * player.softLoad + .20 * player.softPlow);
    treadPressure[3] = impact;
    treadContact[0] = hull.x[rear]; treadContact[1] = hull.y[rear];
    treadContact[2] = Math.min(245, Math.abs(speed) / Math.cos(tilt));
    treadContact[3] = trackReach;
  }

  // The grid transfers this pressure to a wider ring of neighbours
  // than individual grain contacts do. Match the direction of the
  // roller wash with a smaller impulse and use the current substep pose.
  function shaftGridTransfer(i, x, y, dt) {
    if (!rigFluidStep || rigMotion.vy <= 4 || liquidOrigin[i] === SAND_ORIGIN ||
        Math.abs(x - trackShaftX) >= TILE * .5) return;
    var dx = x - rigFluidStep.ox - PLAYER_W * .5, dy = y - rigFluidStep.b;
    if (dy > 9 || dy < -24) return;
    var side = mtnEase(5, 10, Math.abs(dx)), wrap = mtnEase(8, 23, -dy);
    var ux = Math.max(-1, Math.min(1, dx * .33)) * (1 - side - wrap);
    var uy = -side * (1 - wrap) * mtnEase(-5, 3, -dy);
    var rate = (1 - mtnEase(1, 9, dy)) * (1 - mtnEase(15, 24, -dy));
    var target = Math.min(195, rigMotion.vy) * .76 / LIQUID_TIMESCALE;
    var push = Math.max(0, target - liquidVX[i] * ux - liquidVY[i] * uy) * (1 - Math.exp(-dt * rate * 54));
    liquidVX[i] += ux * push;
    liquidVY[i] += uy * push;
  }

  // The fallback shares momentum through its grid. Give the front
  // face's impulse to actual grains before scattering to cells.
  function treadGridTransfer(i, x, y, dt) {
    var shoe = treadPressure, belt = treadContact;
    var dx = x - shoe[0], dy = y - shoe[1];
    if (dx * dx + dy * dy >= 740 || liquidDensity[i] < 1.2) return;
    var ax = shoe[0] - belt[0], ay = shoe[1] - belt[1];
    var span = Math.max(1, Math.sqrt(ax * ax + ay * ay));
    ax /= span; ay /= span;
    var nx = ax < 0 ? ay : -ay, ny = Math.abs(ax);
    var u = dx * ax + dy * ay, depth = dx * nx + dy * ny;
    var sand = liquidOrigin[i] === SAND_ORIGIN;
    var skin = Math.max(0, 1 - Math.abs(depth - 2) / (sand ? 8 : 11));
    if (skin <= 0) return;
    var face = Math.max(0, 1 - Math.abs(u) / Math.max(.1, Math.min(belt[3], sand ? 9 : 16)));
    var load = skin * Math.min(1, (liquidDensity[i] - 1.2) * .7);
    var vn = liquidVX[i] * ax + liquidVY[i] * ay;
    var press = Math.max(0, belt[2] - vn) * Math.min(1, belt[2] / 110) * face * shoe[2];
    var push = press * (1 - Math.exp(-dt * load * (sand ? 27 : 9)));
    var normal = push * (u < 1 ? (sand ? .08 : .35) : (sand ? -.18 : -.38));
    if (shoe[3] > 0 && u > -span && u < 0) {
      var impact = Math.min(32, shoe[3] * dt) * load;
      push += (1 + 2 * u / span) * impact * (sand ? .35 : .26);
      normal += impact * (sand ? .08 : .35);
    }
    if (Math.abs(push) + Math.abs(normal) < .01) return;
    liquidVX[i] += ax * push + nx * normal;
    liquidVY[i] += ay * push + ny * normal;
    liquidSleeping[i] = liquidRestFrames[i] = 0;
  }

  // ?drifts=3 drops the starter rig into a one-tile shaft. Use the
  // ordinary parked grain store so the loading and landing paths match play.
  function seedSnowShaft() {
    var col = DECK_CENTER_COL - 69, floor = SKY_ROWS + 14;
    for (var r = SKY_ROWS; r <= floor; r++) {
      for (var c = col - 1; c <= col + 1; c++) {
        if (c === col && r < floor) world[r][c] = null;
        else if (!world[r][c] || c === col) world[r][c] = { type:'dirt', hp:ORES.dirt.hp };
      }
    }
    var spacing = snowContactRadius() * 2;
    for (var j = 0; j < 56; j++) {
      for (var k = 0; k < 22; k++) {
        var x = (col + .5) * TILE + (k - 10.5 + .22 * (wHash(k, j, 915) - .5)) * spacing;
        if (snowStore(x, floor * TILE - .8 - j * spacing, 0, 0)) {
          snow.mass++; snow.emitted++;
        }
      }
    }
    return (col + .5) * TILE;
  }

  // ?drifts=1 is a disposable start west of the lake. Only initial
  // particles are specified. All subsequent motion is ordinary play.
  // ?drifts=2 places the same approach at the west lake's edge.
  function seedDrivingBanks(lakeside) {
    var start = lakeside ? rainBasinSites()[1].left * TILE - 248 : (DECK_CENTER_COL - 69) * TILE;
    var floor = SKY_ROWS * TILE;
    var step = snowContactRadius() * 2;
    if (!lakeside) sandSeedBank(start + 355, 210, 34);
    sandSeedBank(start - 256, 205, 27);
    for (var dx = -156; dx < (lakeside ? 246 : 684); dx += step) {
      var x = start + dx, col = Math.floor(x / TILE);
      if (!tileAt(SKY_ROWS, col) || !liquidWorldSolidAt(x, floor + 1)) continue;
      var h = Math.max(0, 34 - Math.abs(dx - 138) * .32, 17 - Math.abs(dx + 86) * .25,
        41 - Math.abs(dx - 564) * .42, 16 - Math.abs(dx - 631) * .31);
      for (var r = 0; (r + .5) * step < h; r++) {
        var jitter = wHash(Math.floor(x / step), r, 755) - .5;
        if (snowStore(x + ((r & 1) * .5 + jitter * .14) * step, floor - .76 - r * step, 0, 0)) {
          snow.mass++; snow.emitted++;
        }
      }
    }
    return start;
  }
