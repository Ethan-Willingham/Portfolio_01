  /* ---- Tread contact with loose grains ---- */
  // A local cross section of the *current* solver particles. The weather
  // landing map can be several readbacks old and includes airborne flakes
  // as soon as they land. Never use it as a platform for the rig.
  var trackCols = 11, trackRows = 256, trackPitch = 3, trackStep = 2;
  var trackBins = trackCols * trackRows;
  var trackTop = new Float32Array(trackBins), trackBottom = new Float32Array(trackBins);
  var trackMass = new Uint16Array(trackBins), trackSand = new Uint16Array(trackBins);
  var trackY = new Float32Array(trackCols), trackBase = new Float32Array(trackCols);
  var trackMix = new Float32Array(trackCols), trackCount = new Float32Array(trackCols);
  var trackBed = { y: 0, slope: 0, depth: 0, load: 0, sand: 0, plow: 0, sink: 0 };
  var trackGrainsNear = false;

  // A charge uses a narrower footprint and never changes the flag
  // that asks the grain solver for more frequent rig contact samples.
  function trackProbe(feet, travel, chargeX) {
    var rig = chargeX === undefined;
    if (rig) trackGrainsNear = false;
    if (!liquidCount || !snow.active || bathMode || lunarActive) return null;
    var mid = rig ? player.x + PLAYER_W * .5 : chargeX;
    var left = (Math.floor(mid / trackPitch) - 5) * trackPitch;
    var top = Math.floor((feet - 18) / trackStep) * trackStep;
    var right = left + trackPitch * trackCols, bottom = top + trackRows * trackStep;
    var count = 0, nearest = Infinity;
    trackMass.fill(0); trackSand.fill(0);
    for (var i = 0; i < liquidCount; i++) {
      if (liquidType[i] !== 5) continue;
      var x = liquidX[i], y = liquidY[i];
      if (x < left || x >= right || y < top || y >= bottom) continue;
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
    var crushable = Math.max(0, (depth - grains / (trackPitch * .76)) / w);
    var loose = Math.min(1, crushable / 5);
    var advance = rig ? Math.min(1, Math.abs(player.vx) / 110) : 0;
    // The wider CPU ring and the phone's coarser grain steps already
    // displace more powder than the finer desktop contact solve.
    trackBed.sink = snowShare * advance * Math.min(4.3, trackBed.depth * .21, crushable) *
      (grid ? .22 : isMobile ? .37 : .73);
    trackBed.plow = snowShare * Math.min(1, trackBed.depth / 17) *
      (.34 + .34 * loose + .58 * nose / Math.max(1, 7 * noseWeight));
    return trackBed;
  }

  function releaseTracks() {
    player.softLoad = player.softPlow = player.softSlope = player.softSand = player.softCompression = 0;
  }

  // Solve only inward motion. On a convex crest the ground falls away
  // faster than gravity can follow, so the outgoing tangent becomes flight.
  // Penetration recovery never adds launch velocity or crosses a ceiling.
  function resolveTrackContact(dt, ny, drillDown, drive) {
    var oldLoad = player.softLoad, oldSlope = player.softSlope, feet = player.y + PLAYER_H;
    releaseTracks();
    if (player.thrusting || player.onJello || playerInMiningPose() || player.waterFrac > .36) return false;
    var bed = trackProbe(feet, ny - player.y);
    // Catch a dive once at the top. A held Down can then push
    // through the whole pile without re-landing on buried layers.
    if (!bed || (drillDown && (oldLoad || feet > bed.y + 1 || player.vy < 160))) return false;
    // Filter the slope over the suspension response time. The height
    // and load still come straight from this frame's particles.
    // The leading links press into unbroken snow while the back of
    // the belt rides in its rut. Discount that lip from the climb angle.
    var slope = bed.slope;
    if (slope * player.vx < 0) slope -= Math.sign(slope) * Math.min(Math.abs(slope), bed.sink / 15);
    if (oldLoad) slope += (oldSlope - slope) * Math.exp(-38 * dt);
    // Contact begins at the loose surface. The normal force arrests
    // motion gradually through the yielding layer, keeping traction
    // while sinking. Past a crest the tracks are free immediately.
    if (ny + PLAYER_H < bed.y - (oldLoad ? .55 : 0)) return false;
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
    }
    var speed = player.vy;
    // Static brake holds a parked crawler. A moving one trades horizontal
    // momentum for height; a crushing landing dissipates most lateral kick.
    if (drive || Math.abs(player.vx) > .5) {
      player.vx += slope * Math.min(impulse, Math.abs(player.vx) + 22);
    }
    player.vy = Math.max(speed - impulse, Math.min(speed, slope * player.vx + give));
    player.y = y;
    player.softSlope = slope;
    player.softLoad = bed.load;
    player.softSand = bed.sand;
    player.softPlow = bed.plow;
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

  // The back of a moving belt curls away from the bed. Its contact
  // patch follows the actual lower hull corner, even during reversal.
  // The particle solver applies tangential shear only at that patch.
  var treadContact = new Float32Array(4);
  function treadContactUpdate() {
    var speed = player.softLoad * player.vx * treadSlip();
    if (!(Math.abs(speed) > 8) || !player.onGround || gameOver || gameWon || bathMode || playerInMiningPose()) {
      treadContact[2] = treadContact[3] = 0;
      return;
    }
    var hull = rigContactHull(), rear = speed * player.dir > 0 ? hull.n - 1 : hull.n - 2;
    var tilt = player.bodyTiltRender;
    treadContact[0] = hull.x[rear]; treadContact[1] = hull.y[rear];
    treadContact[2] = speed; treadContact[3] = Math.tan(tilt) * speed;
  }

  // ?drifts=1 is a disposable start west of the lake. Only initial
  // particles are specified. All subsequent motion is ordinary play.
  function seedDrivingBanks() {
    var start = (DECK_CENTER_COL - 69) * TILE, floor = SKY_ROWS * TILE;
    var step = snowContactRadius() * 2;
    sandSeedBank(start + 355, 210, 34);
    sandSeedBank(start - 256, 205, 27);
    for (var dx = -156; dx < 684; dx += step) {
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
