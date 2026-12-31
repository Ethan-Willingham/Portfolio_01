  /* ---- Sky slimes: rock-crusted rubber-ball guests for the bathhouse ----
     Bulk motion is a hard elastic circle with swept-size substeps. The
     outline and eye have their own damped springs, so a bounce stays crisp
     without ever feeding render deformation back into collision energy.
     These are guests, independent of the parked underground NPC brains. */
  var skySlimes = [];
  // The standalone lodge has its own guest stream. In the valley, the clock
  // starts only once the doors are open and the rig has met its first foe.
  var SKY_SLIME_AUTO_ARRIVALS = typeof bathPreview !== 'undefined' && bathPreview;
  var SKY_SLIME_FIRST_DELAY = 6;
  var skySlimeNext = SKY_SLIME_FIRST_DELAY;
  var skySlimeFirstArrival = true;
  var skySlimeSerial = 1;
  var skySlimeDust = [];
  var SKY_SLIME_MAX = 2; // outdoor rocks, including a carried visitor; two more fit inside
  // More inertia against the rig, but slower ballistic arcs. Mass and
  // gravity are separate: these guests resist a shove without falling faster.
  var SKY_SLIME_GRAVITY = 300;
  var SKY_SLIME_MASS = 2.5; // radius-25 guest; the rig has mass 6
  // Once bumped into play, lose sideways momentum within the next bounce
  // so a missed header stays catchable. Vertical springs keep their lift.
  var SKY_SLIME_PLAY_DRAG = 0.9; // per second, horizontal travel and spin
  var SKY_SLIME_PLAY_ROLL_GRIP = 3; // maximum multiplier on rolling resistance
  // Shared warm stone ramp from PIXEL_ART.md.
  var SKY_SLIME_RAMP = ['#252320', '#3e3830', '#5a5248', '#7a706a', '#9e9488', '#c0b8b0'];
  var skySlimeRigLast = null;
  // Rocky visitors share the inset rig silhouette used by gel and liquids.
  var SKY_SLIME_RIG_RESTITUTION = 0.90;
  var SKY_SLIME_ROOF_RESTITUTION = 0.96;
  var SKY_SLIME_RIG_LANDING_RESTITUTION = 0.98;
  // A compressed guest stores most of the landing energy in its springy
  // body. Keep only this fraction of normal ground damping under that load.
  var SKY_SLIME_COMPRESSION_LOSS = 0.20;
  var SKY_SLIME_RIG_SIDE_RESTITUTION = 0.10;
  var SKY_SLIME_RIG_SIDE_YIELD = 130;
  var SKY_SLIME_RIG_FRICTION = 0.04;
  var SKY_SLIME_ROOF_FRICTION = 0.16;
  var SKY_SLIME_GROUND_POP_LIFT = 2.15;
  var SKY_SLIME_JET_RANGE = 160;
  var SKY_SLIME_JET_SPREAD = 0.46;
  var SKY_SLIME_JET_COUPLING = 1.4; // pressure includes gas deflected back off the crust
  var SKY_SLIME_JET_SPEED = 480;

  function skySlimeClamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  function skySlimeFresh(x, y) {
    var seed = Math.random();
    return {
      id: skySlimeSerial++, x: x, y: y, vx: 0, vy: 0,
      r: 22 + Math.random() * 5, oval: 1,
      eyeSize: 0.40 + Math.random() * 0.025, seed: seed,
      age: 0, bounces: 0, wet: 0, settled: false, entry: 1,
      bounce: 0.86 + Math.random() * 0.015,
      angle: (Math.random() - 0.5) * 0.24, spin: (Math.random() - 0.5) * 1.5,
      squash: 0, squashV: 0, eye: 0.85, eyeV: 0,
      pupilX: 0, pupilY: 0, pupilVX: 0, pupilVY: 0,
      visit: 'land', visitT: 0, hopIn: 1, wanderDir: Math.random() < 0.5 ? -1 : 1,
      glanceIn: 3 + seed * 5, glanceT: 0,
      blink: 0, blinkIn: 1.4 + Math.random() * 2.8,
      _trail: [], _trailT: 0, _liquidT: 0, _wetTarget: 0,
      _ground: false, _impactT: 0, _sleepT: 0
    };
  }

  function skySlimeSpawn(x, y) {
    if (skySlimes.length + (typeof siphon !== 'undefined' && siphon.passenger ? 1 : 0) >= SKY_SLIME_MAX) return null;
    var automatic = !isFinite(x);
    var landX = automatic ? (typeof skySlimeLandingX === 'function' ? skySlimeLandingX() :
      (DECK_LEFT_COL - 18) * TILE) : x;
    landX = skySlimeClamp(landX, TILE * 3, (COLS - 3) * TILE);
    var sx = automatic ? landX + 105 + Math.random() * 55 : landX;
    var sy = isFinite(y) ? y : SKY_ROWS * TILE - 380 - Math.random() * 90;
    var s = skySlimeFresh(sx, sy);
    s.hue = [152,338,197,36,271,11,155,211][s.id%8];
    s.vy = 125 + Math.random() * 32;
    // A diagonal arrival is legible against the vertical town silhouettes.
    var fallTime = (Math.sqrt(s.vy * s.vy + 2 * SKY_SLIME_GRAVITY *
      Math.max(40, SKY_ROWS * TILE - s.r - sy)) - s.vy) / SKY_SLIME_GRAVITY;
    s.vx = automatic ? (landX - sx) / Math.max(0.4, fallTime) : (Math.random() - 0.5) * 95;
    skySlimes.push(steadyNumbers(s));
    return s;
  }

  function skySlimeReset() {
    skySlimes.length = 0;
    skySlimeDust.length = 0;
    skySlimeNext = SKY_SLIME_FIRST_DELAY;
    skySlimeFirstArrival = true;
    skySlimeSerial = 1;
    skySlimeRigLast = null;
  }

  function skySlimeRecord(s) {
    var out = {};
    // Identity and the visit state travel with a carried guest.
    Object.keys(s).forEach(function (key) {
      if (key.charAt(0) !== '_' && key !== 'pearlProgress' && key !== 'gardenLot' && s[key] !== undefined) out[key] = s[key];
    });
    return JSON.parse(JSON.stringify(out));
  }

  function skySlimeSave() {
    return { next: skySlimeNext, firstArrival: skySlimeFirstArrival,
      serial: skySlimeSerial, slimes: skySlimes.map(skySlimeRecord) };
  }

  function skySlimeHydrate(data) {
    if (!data || !isFinite(data.x) || !isFinite(data.y)) return null;
    var nextId=skySlimeSerial;
    var s = skySlimeFresh(data.x, data.y);
    if (isFinite(data.id) && data.id>0) skySlimeSerial=nextId;
    Object.keys(data).forEach(function (key) {
      if (key.charAt(0) !== '_' && key !== '__proto__' && key !== 'constructor') s[key] = data[key];
    });
    s.r = skySlimeClamp(isFinite(s.r) ? s.r : 25, 22, 27);
    s.vx = skySlimeClamp(isFinite(s.vx) ? s.vx : 0, -700, 700);
    s.vy = skySlimeClamp(isFinite(s.vy) ? s.vy : 0, -700, 700);
    s.oval = 1;
    s.bounce = s.bounce >= 0.86 ? skySlimeClamp(s.bounce, 0.86, 0.875) : 0.86 + s.seed * 0.015;
    s.eyeSize = skySlimeClamp(isFinite(s.eyeSize) ? s.eyeSize : 0.41, 0.40, 0.425);
    s.id = Math.max(1, Math.floor(isFinite(s.id) ? s.id : skySlimeSerial++));
    skySlimeSerial = Math.max(skySlimeSerial, s.id + 1);
    delete s.pearlProgress; delete s.gardenLot;
    if (['land', 'wander', 'seek', 'depart', 'inside'].indexOf(s.visit) < 0) s.visit = 'land';
    return s;
  }

  function skySlimeRestore(data) {
    skySlimes.length = 0;
    skySlimeDust.length = 0;
    skySlimeSerial = data && isFinite(data.serial) ? Math.max(1, data.serial) : 1;
    skySlimeNext = data && isFinite(data.next) ? skySlimeClamp(data.next, 3, 100) : 7;
    // Loading a save cannot bypass the town and encounter requirements.
    skySlimeFirstArrival = !!(data && data.firstArrival === true);
    var list = Array.isArray(data) ? data : data && data.slimes;
    if (!Array.isArray(list)) return;
    for (var i = 0; i < Math.min(SKY_SLIME_MAX, list.length); i++) {
      var s = skySlimeHydrate(list[i]);
      if (s) skySlimes.push(steadyNumbers(s));
    }
  }

  function skySlimeCapture(x, y, radius) {
    var best = -1, bestD = Infinity;
    for (var i = 0; i < skySlimes.length; i++) {
      var s = skySlimes[i], dx = s.x - x, dy = s.y - y, d = dx * dx + dy * dy;
      if (s.age < 1.5 || s.entry > 0.12 || Math.hypot(s.vx, s.vy) > 95 ||
          (!s._ground && !s.settled && s.wet < 0.18)) continue;
      if (typeof liquidLineClear === 'function' && !liquidLineClear(x, y, s.x, s.y)) continue;
      if (d < (radius + s.r) * (radius + s.r) && d < bestD) { best = i; bestD = d; }
    }
    if (best < 0) return null;
    return skySlimeRecord(skySlimes.splice(best, 1)[0]);
  }

  function skySlimeRelease(data, x, y, vx, vy) {
    if (skySlimes.length >= SKY_SLIME_MAX || !isFinite(x + y)) return null;
    var s = skySlimeHydrate(data || { x: x, y: y });
    if (!s) return null;
    s.x = skySlimeClamp(x, s.r + 1, COLS * TILE - s.r - 1);
    s.y = y;
    // A full-size guest cannot spawn inside the nozzle's supporting ledge.
    // Find clearance above the intended release, preserving horizontal aim.
    for (var k = 0; k < 14 && solidAt(s.x - s.r, s.y - s.r,
      s.r * 2, s.r * 2); k++) s.y -= 8;
    s.vx = skySlimeClamp(isFinite(vx) ? vx : 70, -280, 280);
    s.vy = skySlimeClamp(isFinite(vy) ? vy : -110, -280, 280);
    s.age = Math.max(3, s.age);
    s.entry = 0; s.settled = false; s.bounces = 0;
    s.squash = -0.1; s.squashV = 1.6;
    skySlimes.push(steadyNumbers(s));
    return s;
  }

  function skySlimeBlink(s) {
    if (s.blink > 0 || s._blinkCool > 0) return;
    s.blink = 0.16;
    s._blinkCool = 0.45;
    s.blinkIn = 3.5 + Math.random() * 4.5;
  }

  function skySlimeImpact(s, nx, ny, speed) {
    if (speed < 25 || s._impactT > 0) return;
    s._impactT = 0.065;
    s.bounces++;
    s._impactNX = nx; s._impactNY = ny;
    s.squashV += Math.min(4.2, speed * 0.007);
    s.entry *= 0.12;
    if (speed < 75 || s.wet > 0.28) return;
    var count = Math.min(11, 3 + Math.floor(speed / 70));
    for (var i = 0; i < count; i++) {
      if (skySlimeDust.length >= 90) skySlimeDust.shift();
      var tangent = (Math.random() - 0.5) * speed * 0.33;
      var lift = 15 + Math.random() * Math.min(95, speed * 0.2);
      skySlimeDust.push({ x: s.x - nx * s.r, y: s.y - ny * s.r,
        vx: -ny * tangent + nx * lift, vy: nx * tangent + ny * lift,
        life: 0.34 + Math.random() * 0.26, max: 0.6, r: 0.9 + Math.random() * 1.6 });
    }
  }

  function skySlimeTileAt(x, y) {
    var r = Math.floor(y / TILE), c = Math.floor(x / TILE), tile = tileAt(r, c);
    return tile && tile.bore && drillBoreOpenAt(r, c, x, y) ? null : tile;
  }

  function skySlimeTerrain(s) {
    s._ground = false;
    // Two projection sweeps resolve adjoining floor/wall corners without
    // the diagonal drift that a tile-center repulsion creates on flat soil.
    for (var pass = 0; pass < 2; pass++) {
      var c0 = Math.floor((s.x - s.r) / TILE), c1 = Math.floor((s.x + s.r) / TILE);
      var r0 = Math.floor((s.y - s.r) / TILE), r1 = Math.floor((s.y + s.r) / TILE);
      for (var rr = r0; rr <= r1; rr++) for (var cc = c0; cc <= c1; cc++) {
        var tile = tileAt(rr, cc);
        if (!tile || (tile !== 'wall' && tile.type === 'jello')) continue;
        var qx = skySlimeClamp(s.x, cc * TILE, (cc + 1) * TILE);
        var qy = skySlimeClamp(s.y, rr * TILE, (rr + 1) * TILE);
        if (tile.bore) {
          var near = slimeBoreNearest(rr, cc, s.x, s.y, s.r * s.r);
          if (!near) continue;
          qx = near.x; qy = near.y;
        }
        var dx = s.x - qx, dy = s.y - qy, d2 = dx * dx + dy * dy;
        if (d2 >= s.r * s.r) continue;
        var nx, ny, overlap;
        if (d2 > 0.000001) {
          var dist = Math.sqrt(d2); nx = dx / dist; ny = dy / dist; overlap = s.r - dist;
        } else {
          // Only restores/spawning can start with the center inside a tile.
          var left = s.x - cc * TILE, right = (cc + 1) * TILE - s.x;
          var top = s.y - rr * TILE, bottom = (rr + 1) * TILE - s.y;
          var nearest = Math.min(left, right, top, bottom);
          nx = nearest === left ? -1 : nearest === right ? 1 : 0;
          ny = nx ? 0 : nearest === top ? -1 : 1;
          overlap = s.r + nearest;
        }
        s.x += nx * (overlap + 0.006); s.y += ny * (overlap + 0.006);
        if (ny < -0.6) s._ground = true;
        var vn = s.vx * nx + s.vy * ny;
        if (vn < 0) {
          var soft = tile !== 'wall' && (tile.type === 'dirt' || tile.type === 'sand');
          // A given surface keeps its restitution. Energy decays by e^2
          // each bounce; the material never gets less springy with age.
          var restitution = -vn < 18 ? 0 : s.bounce * (soft ? 0.88 : 1);
          var normalDV = -(1 + restitution) * vn;
          s.vx += normalDV * nx; s.vy += normalDV * ny;
          // Coulomb contact friction transfers slide into spin, conserving
          // the sphere's rolling inertia (I = 2/5 mr^2).
          var tx = -ny, ty = nx;
          var slip = s.vx * tx + s.vy * ty - s.spin * s.r;
          var frictionLimit = normalDV * (soft ? 0.30 : 0.24);
          var friction = skySlimeClamp(-slip / 3.5, -frictionLimit, frictionLimit);
          s.vx += friction * tx; s.vy += friction * ty;
          s.spin -= friction / (0.4 * s.r);
          if (ny < -0.6) {
            // Crust deformation absorbs some rolling energy on landing,
            // even when spin already matches travel and there is no slip.
            // Scale translation and spin together, without reversing either.
            var tangentSpeed = s.vx * tx + s.vy * ty;
            var loss = Math.min(Math.abs(tangentSpeed), Math.max(0, normalDV - 18) * (soft ? 0.055 : 0.035));
            var grip = Math.abs(tangentSpeed) > 0.001 ? 1 - loss / Math.abs(tangentSpeed) : 1;
            s.vx -= tangentSpeed * (1 - grip) * tx;
            s.vy -= tangentSpeed * (1 - grip) * ty;
            s.spin *= grip;
            s._rollingDrag = soft ? 52 : 34;
          }
          if (ny < -0.6 && vn < -55) skySlimeBlink(s);
          skySlimeImpact(s, nx, ny, -vn);
        }
      }
    }
    // The separation skin can exceed a very small high-refresh gravity
    // step. Keep foot support through that gap, so rest/capture never
    // alternates on successive frames at 120 Hz and above.
    if (!s._ground && s.vy >= 0 && s.vy < 12) {
      var foot = skySlimeTileAt(s.x, s.y + s.r + 0.08);
      if (foot && (foot === 'wall' || foot.type !== 'jello')) s._ground = true;
    }
  }

  function skySlimeBodies() {
    for (var i = 0; i < skySlimes.length; i++) for (var j = i + 1; j < skySlimes.length; j++) {
      var a = skySlimes[i], b = skySlimes[j], dx = b.x - a.x, dy = b.y - a.y;
      var min = a.r + b.r, d2 = dx * dx + dy * dy;
      if (d2 >= min * min) continue;
      var d = Math.sqrt(d2), nx = d > 0.001 ? dx / d : 1, ny = d > 0.001 ? dy / d : 0;
      var invA = 1 / (a.r * a.r), invB = 1 / (b.r * b.r), sum = invA + invB;
      var overlap = min - d + 0.01;
      a.x -= nx * overlap * invA / sum; a.y -= ny * overlap * invA / sum;
      b.x += nx * overlap * invB / sum; b.y += ny * overlap * invB / sum;
      var relative = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      if (relative < 0) {
        var impulse = -(1 + (relative < -18 ? 0.84 : 0)) * relative / sum;
        a.vx -= nx * impulse * invA; a.vy -= ny * impulse * invA;
        b.vx += nx * impulse * invB; b.vy += ny * impulse * invB;
        if (a.playing || b.playing) { skySlimePlayContact(a); skySlimePlayContact(b); }
        skySlimeImpact(a, -nx, -ny, -relative * 0.6);
        skySlimeImpact(b, nx, ny, -relative * 0.6);
      }
      a.settled = b.settled = false;
    }
  }

  function skySlimeExpression(s, h) {
    s.blink = Math.max(0, (s.blink || 0) - h);
    s._blinkCool = Math.max(0, (s._blinkCool || 0) - h);
    s.blinkIn = (isFinite(s.blinkIn) ? s.blinkIn : 3.5 + s.seed * 4.5) - h;
    if (s.blinkIn <= 0) skySlimeBlink(s);
    // A loose black disk inside a white plastic eye, not a flesh eyelid.
    // The disk lags changes in body velocity and rebounds off its cup.
    s.glanceIn = (isFinite(s.glanceIn) ? s.glanceIn : 4) - h;
    s.glanceT = Math.max(0, (s.glanceT || 0) - h);
    var near = typeof player !== 'undefined' && Math.hypot(player.x - s.x, player.y - s.y) < TILE * 6;
    if (s.glanceIn <= 0) {
      s.glanceIn = 5 + Math.random() * 7;
      if (near && s.settled && Math.random() < 0.45) s.glanceT = 0.7 + Math.random() * 0.7;
    }
    var ax = isFinite(s._eyeVX) ? (s.vx - s._eyeVX) / h : 0;
    var ay = isFinite(s._eyeVY) ? (s.vy - s._eyeVY) / h : 0;
    s._eyeVX = s.vx; s._eyeVY = s.vy;
    s.pupilVX += -skySlimeClamp(ax, -4000, 4000) * 0.04 * h;
    s.pupilVY += (28 - skySlimeClamp(ay, -4000, 4000) * 0.04) * h;
    if (s.glanceT > 0 && near) {
      var dx = player.x + PLAYER_W / 2 - s.x, dy = player.y + PLAYER_H / 2 - s.y;
      var len = Math.max(1, Math.hypot(dx, dy));
      s.pupilVX += (dx / len * 3 - s.pupilX) * 65 * h;
      s.pupilVY += (dy / len * 3 - s.pupilY) * 65 * h;
    }
    var drag = Math.exp(-2.4 * h);
    s.pupilVX *= drag; s.pupilVY *= drag;
    s.pupilX += s.pupilVX * h; s.pupilY += s.pupilVY * h;
    var limit = s.r * s.eyeSize * 0.47, len = Math.hypot(s.pupilX, s.pupilY);
    if (len > limit) {
      var nx = s.pupilX / len, ny = s.pupilY / len;
      s.pupilX = nx * limit; s.pupilY = ny * limit;
      var speed = s.pupilVX * nx + s.pupilVY * ny;
      if (speed > 0) { s.pupilVX -= 1.62 * speed * nx; s.pupilVY -= 1.62 * speed * ny; }
    }
    s.squashV += (-s.squash * 390 - s.squashV * 19) * h;
    s.squash = skySlimeClamp(s.squash + s.squashV * h, -0.055, 0.115);
  }

  function skySlimePlayContact(s) {
    s.playing = true; s.playRest = 0;
    s._interactT = 2.5; s.hopIn = Math.max(s.hopIn, 1.5);
  }

  function skySlimeRigContact(s, rx, ry) {
    var hull = rigContactHull(rx, ry), radius = s.r;
    if (s.x + radius < hull.l || s.x - radius > hull.r ||
        s.y + radius < hull.t || s.y - radius > hull.b) return null;
    var q = rigHullQuery(hull, s.x, s.y);
    if (q.distance >= radius) return null;
    return { nx: q.nx, ny: q.ny, depth: radius - q.distance + 0.006 };
  }

  function skySlimeSupportsRig(px, py) {
    if (typeof bathMode !== 'undefined' && bathMode) return false;
    for (var i = 0; i < skySlimes.length; i++) {
      var s = skySlimes[i];
      if (!s._ground || Math.abs(s.vy) >= 12) continue;
      var contact = skySlimeRigContact(s, px, py);
      if (contact && contact.ny > 0.6 && contact.depth < 2) return true;
    }
    return false;
  }

  function skySlimeTerrainBlocked(s, x, y) {
    var radius = s.r - 0.001;
    for (var r = Math.floor((y - radius) / TILE); r <= Math.floor((y + radius) / TILE); r++) {
      for (var c = Math.floor((x - radius) / TILE); c <= Math.floor((x + radius) / TILE); c++) {
        var tile = tileAt(r, c);
        if (!tile || (tile !== 'wall' && tile.type === 'jello')) continue;
        if (tile.bore) {
          if (slimeBoreNearest(r, c, x, y, radius * radius)) return true;
          continue;
        }
        var dx = x - skySlimeClamp(x, c * TILE, (c + 1) * TILE);
        var dy = y - skySlimeClamp(y, r * TILE, (r + 1) * TILE);
        if (dx * dx + dy * dy < radius * radius) return true;
      }
    }
    return false;
  }

  function skySlimePlayer(s, rx, ry, rvx, rvy) {
    if (typeof bathMode !== 'undefined' && bathMode) return;
    var contact = skySlimeRigContact(s, rx, ry);
    if (!contact || contact.depth <= 0) return;
    var nx = contact.nx, ny = contact.ny, depth = contact.depth;
    var mass = SKY_SLIME_MASS * s.r * s.r / 625, invMass = 1 / mass, invRig = 1 / 6;
    // Separate both bodies. A floor or wall takes the load on its blocked
    // axis: a grounded guest cannot be pushed through the floor, and a
    // grounded rig cannot lose a roof bounce to downward recoil into soil.
    var bx = invMass, by = invMass, rxMass = invRig, ryMass = invRig;
    var share = depth / (invMass + invRig);
    if (skySlimeTerrainBlocked(s, s.x + nx * share * invMass, s.y)) bx = 0;
    if (skySlimeTerrainBlocked(s, s.x, s.y + ny * share * invMass)) by = 0;
    if (solidAt(rx - nx * share * invRig, ry, PLAYER_W, PLAYER_H)) rxMass = 0;
    if (solidAt(rx, ry - ny * share * invRig, PLAYER_W, PLAYER_H)) ryMass = 0;
    if (ny < 0 && rvy >= -1 && player.onGround && !player.onJello &&
        solidAt(rx, ry + 1, PLAYER_W, PLAYER_H)) ryMass = 0;
    var mobility = nx * nx * (bx + rxMass) + ny * ny * (by + ryMass);
    if (mobility < 0.000001) return;
    var correction = depth / mobility;
    var moveX = -nx * correction * rxMass, moveY = -ny * correction * ryMass;
    // The two axis probes can each clear a corner while the diagonal does
    // not. Keep terrain authoritative in that rare fully wedged contact.
    if (solidAt(rx + moveX, ry + moveY, PLAYER_W, PLAYER_H)) {
      rxMass = ryMass = 0;
      mobility = nx * nx * bx + ny * ny * by;
      if (mobility < 0.000001) return;
      correction = depth / mobility; moveX = moveY = 0;
    }
    s.x += nx * correction * bx; s.y += ny * correction * by;
    player.x += moveX; player.y += moveY;
    // Carry only the separation into the sprite. Snapping all the way to
    // the logical position erased its normal motion lag at every touch,
    // producing a visible forward jump followed by another easing cycle.
    if (isFinite(player.renderX)) player.renderX += moveX;
    if (isFinite(player.renderY)) player.renderY += moveY;
    var relative = (s.vx - rvx) * nx + (s.vy - rvy) * ny;
    if (relative >= 0) return;
    var groundPop = ny < -0.1 && Math.abs(nx) > 0.5 && relative < -75 &&
      s._ground && Math.abs(s.vy) < 12 && player.onGround && !player.onJello &&
      Math.abs(rvy) < 12 && solidAt(rx, ry + 1, PLAYER_W, PLAYER_H);
    var incomingEnergy = mass * (s.vx * s.vx + s.vy * s.vy) + 6 * (rvx * rvx + rvy * rvy);
    // The bumper yields under a hard sideways load. Gentle touches and
    // square roof strikes keep their spring; fast glances lose rebound.
    // Smooth compression response keeps stronger hits stronger. It changes
    // only restitution, never the normal, free-flight speed, or shot direction.
    var vertical2 = ny * ny;
    var sideLoad = -relative * Math.abs(nx) / SKY_SLIME_RIG_SIDE_YIELD;
    var sideLoad2 = sideLoad * sideLoad, sideLoad4 = sideLoad2 * sideLoad2;
    var cushion = (1 - vertical2 * vertical2) * sideLoad4 / (1 + sideLoad4);
    var restitution = SKY_SLIME_RIG_RESTITUTION -
      (SKY_SLIME_RIG_RESTITUTION - SKY_SLIME_RIG_SIDE_RESTITUTION) * cushion;
    if (ny < 0) restitution += (SKY_SLIME_ROOF_RESTITUTION - SKY_SLIME_RIG_RESTITUTION) * vertical2 * vertical2;
    // The tracked underbody springs back on a square landing. Its response
    // blends with the yielding side bumper on oblique hits.
    if (ny > 0) restitution += (SKY_SLIME_RIG_LANDING_RESTITUTION - restitution) * ny * ny;
    // A resting rig receives up to one frame of gravity before this pass.
    // Absorb that small load rather than making a perpetual tiny trampoline.
    var resting = ny > 0.6 && by === 0;
    var impulse = -(1 + (relative < -(resting ? 40 : 18) ? restitution : 0)) * relative / mobility;
    s.vx += impulse * nx * bx; s.vy += impulse * ny * by;
    var rigDVX = -impulse * nx * rxMass, rigDVY = -impulse * ny * ryMass;
    // A guest squeezed between a flat track and the floor has two contacts.
    // Resolve their velocity exchange together: the landing compresses the
    // guest against the floor, whose rebound can lift BOTH moving bodies.
    // Position support above still prevents either body entering terrain.
    // Waiting for a later frame made the guest immovable or chattered as the
    // two contacts alternately corrected each other. Each impulse here loses
    // energy through restitution; no launch speed or upward force is added.
    var foot = resting && ny > 0 && Math.abs(nx) < 0.000001 && ryMass > 0 && relative < -40 ?
      skySlimeTileAt(s.x, s.y + s.r + share * invMass + 0.08) : null;
    if (foot && (foot === 'wall' || foot.type !== 'jello')) {
      var soft = foot !== 'wall' && (foot.type === 'dirt' || foot.type === 'sand');
      var groundRestitution = 1 - (1 - s.bounce * (soft ? 0.88 : 1)) * SKY_SLIME_COMPRESSION_LOSS;
      var ballVY = s.vy, rigVY = rvy, contactImpulse = 0;
      for (var pass = 0; pass < 8; pass++) {
        if (ballVY >= rigVY && ballVY <= 0) break;
        if (ballVY < rigVY) {
          var exchange = (1 + restitution) * (rigVY - ballVY) / (invMass + ryMass);
          ballVY += exchange * invMass;
          rigVY -= exchange * ryMass;
          contactImpulse += exchange;
        }
        if (ballVY > 0) ballVY = ballVY < 18 ? 0 : -ballVY * groundRestitution;
      }
      s.vy = ballVY; rigDVY = rigVY - rvy; impulse = contactImpulse;
    }
    player.vx = (player.vx || 0) + rigDVX;
    player.vy = (player.vy || 0) + rigDVY;
    // A brush can roll the ball off the hull. Friction exchanges tangent
    // momentum and spin with the same 2/5 mr^2 inertia as ground contact.
    var tx = -ny, ty = nx;
    var slip = (s.vx - rvx - rigDVX) * tx + (s.vy - rvy - rigDVY) * ty - s.spin * s.r;
    var tangentMobility = tx * tx * (bx + rxMass) + ty * ty * (by + ryMass) + 2.5 * invMass;
    var contactFriction = SKY_SLIME_RIG_FRICTION;
    if (ny < 0) contactFriction += (SKY_SLIME_ROOF_FRICTION - contactFriction) * vertical2;
    var friction = skySlimeClamp(-slip / tangentMobility,
      -impulse * contactFriction, impulse * contactFriction);
    s.vx += friction * tx * bx; s.vy += friction * ty * by;
    s.spin -= friction / (0.4 * mass * s.r);
    player.vx -= friction * tx * rxMass; player.vy -= friction * ty * ryMass;
    // A first grounded drive touch redirects part of the sideways rebound
    // up the armor. Keep the guest's speed, return its horizontal momentum
    // to the rig, and spend only energy left by the damped contact.
    if (groundPop && s.vy < 0 && s.vx * rvx > 0) {
      var speed2 = s.vx * s.vx + s.vy * s.vy;
      var popY = Math.min(s.vy, -Math.min(-s.vy * SKY_SLIME_GROUND_POP_LIFT, Math.sqrt(speed2) * 0.60));
      var lowY = s.vy, highY = Math.min(lowY, popY), popX = s.vx;
      var rigAfterX = rvx + rigDVX - friction * tx * rxMass;
      var rigAfterY = rvy + rigDVY - friction * ty * ryMass;
      for (var popPass = 0; popPass < 10; popPass++) {
        popX = (s.vx < 0 ? -1 : 1) * Math.sqrt(Math.max(0, speed2 - popY * popY));
        var rigPopX = rigAfterX - (popX - s.vx) * mass * rxMass;
        if (mass * speed2 + 6 * (rigPopX * rigPopX + rigAfterY * rigAfterY) <= incomingEnergy) lowY = popY;
        else highY = popY;
        popY = (lowY + highY) * 0.5;
      }
      popX = (s.vx < 0 ? -1 : 1) * Math.sqrt(Math.max(0, speed2 - lowY * lowY));
      player.vx -= (popX - s.vx) * mass * rxMass;
      s.vx = popX; s.vy = lowY;
    }
    if (ny > 0.6) player.onGround = resting && Math.abs(s.vy) < 8 && Math.abs(player.vy) < 8;
    if (s.playing || Math.hypot(rvx, rvy) > 8) skySlimePlayContact(s);
    else { s._interactT = 2.5; s.hopIn = Math.max(s.hopIn, 1.5); }
    s.settled = false;
    skySlimeImpact(s, nx, ny, -relative);
  }

  function skySlimeJetFrame() {
    if (!skySlimes.length || (typeof bathMode !== 'undefined' && bathMode) ||
        typeof rocketJetActive !== 'function' || !rocketJetActive() || !(player.jetForce > 0)) return null;
    var nozzles = rocketNozzles(), ed = rocketExhaustDir(), rays = [], weightSum = 0;
    // Draw anchors use the eased render position. Move them onto the actual
    // rig path for collision; camera/render smoothing cannot drag a guest.
    var shiftX = player.x - (isFinite(player.renderX) ? player.renderX : player.x);
    var shiftY = player.y - (isFinite(player.renderY) ? player.renderY : player.y);
    for (var i = 0; i < nozzles.length; i++) {
      nozzles[i].x += shiftX; nozzles[i].y += shiftY;
    }
    for (var j = -5; j <= 5; j++) {
      var fraction = j / 5, angle = fraction * SKY_SLIME_JET_SPREAD;
      var ca = Math.cos(angle), sa = Math.sin(angle), weight = 1 - 0.75 * fraction * fraction;
      rays.push({ x: ed.x * ca - ed.y * sa, y: ed.x * sa + ed.y * ca, weight: weight });
      weightSum += weight;
    }
    // Share a finite exhaust momentum budget across the two fans. The rig
    // already received engine thrust in update(); do not add that recoil twice.
    return { nozzles: nozzles, rays: rays,
      force: player.jetForce * 6 * SKY_SLIME_JET_COUPLING / (weightSum * nozzles.length) };
  }

  function skySlimeJetClear(x, y, dx, dy, distance) {
    var steps = Math.max(1, Math.ceil(distance / 4));
    for (var i = 0; i <= steps; i++) {
      var d = distance * i / steps, px = x + dx * d, py = y + dy * d;
      if (skySlimeTileAt(px, py)) return false;
      if (typeof rocketInJello === 'function' && rocketInJello(px, py)) return false;
    }
    return true;
  }

  function skySlimeJetStep(jet, h, shiftX, shiftY, rigVX, rigVY) {
    if (!jet) return;
    for (var ni = 0; ni < jet.nozzles.length; ni++) {
      var nozzle = jet.nozzles[ni], ox = nozzle.x + shiftX, oy = nozzle.y + shiftY;
      for (var ri = 0; ri < jet.rays.length; ri++) {
        var ray = jet.rays[ri], nearest = SKY_SLIME_JET_RANGE, target = null;
        // The first circular surface catches this gas, shielding guests behind it.
        for (var si = 0; si < skySlimes.length; si++) {
          var s = skySlimes[si], dx = s.x - ox, dy = s.y - oy;
          var along = dx * ray.x + dy * ray.y;
          if (along <= 0 || along - s.r >= nearest) continue;
          var across2 = dx * dx + dy * dy - along * along;
          if (across2 >= s.r * s.r) continue;
          var distance = along - Math.sqrt(Math.max(0, s.r * s.r - across2));
          if (distance >= 0 && distance < nearest) { nearest = distance; target = s; }
        }
        if (!target || !skySlimeJetClear(ox, oy, ray.x, ray.y, nearest)) continue;
        var hitX = ox + ray.x * nearest - target.x, hitY = oy + ray.y * nearest - target.y;
        var nx = hitX / target.r, ny = hitY / target.r;
        var incidence = Math.max(0, -ray.x * nx - ray.y * ny);
        var falloff = 1 - nearest / SKY_SLIME_JET_RANGE;
        var relative = (target.vx - rigVX) * ray.x + (target.vy - rigVY) * ray.y;
        var closing = skySlimeClamp(1 - relative / SKY_SLIME_JET_SPEED, 0, 1.5);
        var impulse = jet.force * ray.weight * falloff * falloff * closing * h;
        // Pressure acts into the curved face, naturally rolling an offset
        // ball out of the plume. A small skin drag transfers off-center torque.
        var ix = (-nx * incidence * 0.82 + ray.x * 0.18) * impulse;
        var iy = (-ny * incidence * 0.82 + ray.y * 0.18) * impulse;
        var mass = SKY_SLIME_MASS * target.r * target.r / 625;
        target.vx += ix / mass; target.vy += iy / mass;
        target.spin += (hitX * iy - hitY * ix) / (0.4 * mass * target.r * target.r);
        if (target._ground && iy > 0) {
          // The floor carries the downward load. Show a small compression
          // through the existing visual spring, leaving collision energy alone.
          target.squashV += iy / mass * 0.025;
          target._impactNX = 0; target._impactNY = -1;
        }
        if (Math.hypot(ix, iy) / (mass * h) > 2) {
          skySlimePlayContact(target); target.settled = false;
        }
      }
    }
  }

  function skySlimeSubmerged(s, surface, bottom) {
    function below(line) {
      var h = skySlimeClamp((s.y - line) / s.r, -1, 1);
      return (Math.acos(-h) + h * Math.sqrt(Math.max(0, 1 - h * h))) / Math.PI;
    }
    return Math.max(0, below(surface) - below(bottom));
  }

  function skySlimeLandingX() {
    if (skySlimeFirstArrival) return TILE*(DECK_CENTER_COL-0.3);
    if (typeof bathPickSite === 'function' && bathPickSite()) {
      // Land on the dry approach within sight of the tower. Natural ponds
      // remain water sources, not construction lots.
      var door = (banyaDoorX0 + banyaDoorX1) * 0.5;
      for (var k = 0; k < 16; k++) {
        var x = door - TILE * (3 + Math.random() * 7);
        if (tileAt(SKY_ROWS, Math.floor(x / TILE))) return x;
      }
      return door - TILE * 2;
    }
    return (DECK_LEFT_COL - 5) * TILE;
  }

  function skySlimeVisitTick(dt) {
    if (typeof ENABLE_BATH === 'undefined' || !ENABLE_BATH || !bathPickSite()) return;
    var open = bathsOpenForTrade();
    // Until the lodge opens, keep the visitors at play in the street.
    var door = open ? (banyaDoorX0 + banyaDoorX1) * 0.5 : (DECK_CENTER_COL + 5) * TILE;
    for (var i = skySlimes.length - 1; i >= 0; i--) {
      var s = skySlimes[i];
      s.hopIn -= dt;
      if (s.playing) {
        // Player contacts keep control for as long as play continues.
        // Navigation resumes only after physical rest and stepping away.
        var resting = (s._ground || s.wet > 0.18) && Math.hypot(s.vx, s.vy) < 12;
        s.playRest = resting && !(s._interactT > 0) ? (s.playRest || 0) + dt : 0;
        var nearby = Math.hypot(player.x + PLAYER_W / 2 - s.x, player.y + PLAYER_H / 2 - s.y) < TILE * 5;
        if (s.playRest < 1.5 || nearby) continue;
        s.playing = false; s.playRest = 0; s.hopIn = 0.6;
      }
      s.visitT += dt;
      if (s.visit === 'land') {
        if (s.age > 4 && s.entry < 0.05 && (s.settled || s.wet > 0.18)) {
          s.visit = 'wander'; s.visitT = 0; s.hopIn = 0.6;
        }
        continue;
      }
      if (!open && s.visit === 'seek') { s.visit = 'wander'; s.visitT = 0; }
      if (open && s.visit === 'wander' && s.visitT > 7 + s.seed * 6) {
        s.visit = 'seek'; s.visitT = 0;
      }
      if (s.visit === 'depart' && (s.visitT > 14 || Math.abs(s.x - s.departX) > TILE * 9)) {
        skySlimes.splice(i, 1); continue;
      }
      if (s.visit === 'seek' && Math.abs(s.x - door) < 30 &&
          s.y + s.r > SKY_ROWS * TILE - 20 && s.y < SKY_ROWS * TILE + 18 &&
          Math.hypot(s.vx, s.vy) < 70 && !(s._interactT > 0)) {
        if (bathGuestAccept(s)) { skySlimes.splice(i, 1); continue; }
        // A full room leaves newcomers waiting outside, keeping every
        // visitor visible and preserving the population cap.
        s.vx *= Math.exp(-6 * dt);
        continue;
      }
      if (s.hopIn > 0 || s._interactT > 0) continue;
      if (s.wet < 0.18 && (!s._ground || Math.abs(s.vy) > 10 || Math.abs(s.vx) > 35)) continue;
      var dir = s.visit === 'depart' ? s.departDir : s.visit === 'seek' ? (door > s.x ? 1 : -1) : s.wanderDir;
      if (s.visit === 'wander') {
        if (Math.random() < 0.28 || Math.abs(s.x - door) > TILE * 12) s.wanderDir = door > s.x ? 1 : -1;
        dir = s.wanderDir;
      }
      var ahead = skySlimeTileAt(s.x + dir * (s.r + 20), s.y + s.r - 12);
      var shoreHop = s.wet > 0.18 && ahead && Math.abs(s.vy) < 30;
      if (s.wet > 0.18 && !shoreHop) {
        s.vx += skySlimeClamp(dir * 80 - s.vx, -65 * dt, 65 * dt);
        continue;
      }
      // Preserve navigation hop height/range as gravity changes, with a
      // slower cadence. This never runs while the player is juggling a guest.
      var hopScale = Math.sqrt(SKY_SLIME_GRAVITY / 480);
      s.vx = dir * (s.visit === 'wander' ? 56 : 96) * hopScale;
      var rigSpeed = skySlimeRigLast ? (player.x - skySlimeRigLast.x) / dt : (player.vx || 0);
      var parkedRig = Math.abs(rigSpeed) < 25 &&
        (player.x + PLAYER_W / 2 - s.x) * dir > 0 &&
        Math.abs(player.x + PLAYER_W / 2 - s.x) < s.r + TILE * 2 &&
        Math.abs(player.y + PLAYER_H - s.y - s.r) < TILE;
      s.vy = (shoreHop ? -310 : parkedRig ? -290 : ahead ? -235 : -170) * hopScale;
      s.squashV = -2; s._ground = false; s.settled = false;
      s.hopIn = 0.9 + s.seed * 0.35;
    }
  }

  function skySlimeTick(dt) {
    if (!(dt > 0)) return;
    dt = Math.min(dt, 0.1);
    var carried = typeof siphon !== 'undefined' && siphon && siphon.passenger ? 1 : 0;
    var arrivals = SKY_SLIME_AUTO_ARRIVALS ||
      (typeof watch !== 'undefined' && watch && watch.seen && bathsOpenForTrade());
    if (arrivals && player && (skySlimeFirstArrival || player.y < (SKY_ROWS + 6) * TILE) &&
        skySlimes.length + carried < SKY_SLIME_MAX) {
      skySlimeNext -= dt;
      if (skySlimeNext <= 0 && skySlimeSpawn()) {
        skySlimeFirstArrival = false;
        skySlimeNext = 22 + Math.random() * 15;
      }
    }
    skySlimeVisitTick(dt);
    for (var di = skySlimeDust.length - 1; di >= 0; di--) {
      var dust = skySlimeDust[di]; dust.life -= dt;
      if (dust.life <= 0) { skySlimeDust.splice(di, 1); continue; }
      dust.vy += 160 * dt; dust.x += dust.vx * dt; dust.y += dust.vy * dt;
    }
    var steps = Math.max(1, Math.ceil(dt * 240)), h = dt / steps;
    var rigX = player.x, rigY = player.y;
    var previous = skySlimeRigLast || { x: rigX - (player.vx || 0) * dt, y: rigY - (player.vy || 0) * dt };
    if (Math.hypot(rigX - previous.x, rigY - previous.y) > Math.max(100, dt * 1000)) previous = { x: rigX, y: rigY };
    var rigVX = (rigX - previous.x) / dt, rigVY = (rigY - previous.y) / dt;
    var impulseVX = player.vx || 0, impulseVY = player.vy || 0;
    var motionVX = 0, motionVY = 0;
    var renderX = player.renderX, renderY = player.renderY;
    var rigTouched = false;
    var jet = skySlimeJetFrame();
    for (var i = 0; i < skySlimes.length; i++) {
      var s = skySlimes[i];
      s._liquidT -= dt;
      if (s._liquidT <= 0) {
        s._liquidT = Math.hypot(s.vx, s.vy) > 120 ? 0 : 1 / 30;
        var sample = typeof liquidSampleBall === 'function' ? liquidSampleBall(s.x, s.y, s.r) : null;
        s._water = sample;
        if (!sample && typeof liquidSampleCircle === 'function') {
          var fallback = liquidSampleCircle(s.x, s.y, s.r * 1.45);
          s._wetTarget = fallback ? skySlimeClamp(fallback.wet * 1.7, 0, 1) : 0;
        }
      }
      s._trailT += dt;
      if (s.entry > 0.025 && s._trailT > 0.018) {
        s._trailT = 0;
        s._trail.push({ x: s.x, y: s.y, life: 0.5, r: s.r * (0.7 + s.entry * 0.1) });
        if (s._trail.length > 26) s._trail.shift();
      }
      for (var ti = s._trail.length - 1; ti >= 0; ti--) {
        s._trail[ti].life -= dt;
        if (s._trail[ti].life <= 0) s._trail.splice(ti, 1);
      }
    }
    // Headers and side bumps keep the original dribble sweep. A landing
    // changes the remaining trajectory immediately, so its ground return
    // can pass back through the miner without the old downward overrun.
    player.x = previous.x; player.y = previous.y;
    for (var step = 0; step < steps; step++) {
      for (var axis = 0; axis < 2; axis++) {
        var travel = ((axis ? rigVY : rigVX) + (axis ? motionVY : motionVX)) * h;
        var travelX = axis ? 0 : travel, travelY = axis ? travel : 0;
        // update() already handled terrain on the original path. After a
        // ball changes that path, sweep the new motion against terrain too.
        if (rigTouched && solidAt(player.x + travelX, player.y + travelY, PLAYER_W, PLAYER_H)) {
          var lo = 0, hi = 1;
          for (var sweep = 0; sweep < 10; sweep++) {
            var mid = (lo + hi) * 0.5;
            if (solidAt(player.x + travelX * mid, player.y + travelY * mid, PLAYER_W, PLAYER_H)) hi = mid;
            else lo = mid;
          }
          travelX *= lo; travelY *= lo;
          if (axis) {
            player.vy = 0; impulseVY = rigVY; motionVY = -rigVY;
            player.onGround = travel > 0;
            player.onCeiling = travel < 0;
          } else { player.vx = 0; impulseVX = rigVX; motionVX = -rigVX; }
        }
        player.x += travelX; player.y += travelY;
      }
      skySlimeJetStep(jet, h, player.x - rigX, player.y - rigY,
        rigVX + motionVX, rigVY + motionVY);
      for (var si = 0; si < skySlimes.length; si++) {
        var b = skySlimes[si];
        b.age += h; b._impactT = Math.max(0, b._impactT - h);
        b._interactT = Math.max(0, (b._interactT || 0) - h);
        var wetBefore = b.wet;
        b.wet = b._water ? skySlimeSubmerged(b, b._water.surface, b._water.bottom) : b._wetTarget;
        if (wetBefore < 0.04 && b.wet >= 0.04 && b.vy > 100 && !b._splashT && typeof liquidToolImpulse === 'function') {
          liquidToolImpulse(b.x, b.y + b.r * 0.65, b.r * 1.65, b.vx * 0.15, -Math.min(125, b.vy * 0.22));
          b._splashT = 0.4;
        }
        b._splashT = Math.max(0, (b._splashT || 0) - h);
        b.entry = Math.max(0, b.entry - h * (b.bounces ? 0.8 : 0.035));
        // Archimedes lift uses submerged area; drag is relative to the
        // surrounding water and grows with speed. A shallow puddle damps
        // the landing; deeper water arrests a plunge and lets the ball bob.
        b.vy += SKY_SLIME_GRAVITY * (1 - b.wet / 0.72) * h;
        // The GPU mirror includes the wake this very ball just produced.
        // Couple only the slow ambient current, not its own delayed impact
        // jet, which otherwise feeds energy back into repeated water hops.
        var flowBlend = 1 - Math.exp(-h / 0.18);
        b._flowX = (b._flowX || 0) + ((b._water ? skySlimeClamp(b._water.vx, -60, 60) : 0) - (b._flowX || 0)) * flowBlend;
        b._flowY = (b._flowY || 0) + ((b._water ? skySlimeClamp(b._water.vy, -30, 30) : 0) - (b._flowY || 0)) * flowBlend;
        var flowX = b._flowX, flowY = b._flowY;
        var relativeSpeed = Math.hypot(b.vx - flowX, b.vy - flowY);
        var drag = Math.exp(-0.008 * h) / (1 + b.wet * (4.5 + relativeSpeed * 0.018) * h);
        b.vx = flowX + (b.vx - flowX) * drag; b.vy = flowY + (b.vy - flowY) * drag;
        if (b.playing) {
          // Fade into the existing water resistance as the guest submerges.
          // Spin loses the same fraction, so landing cannot restore the
          // sideways speed from a still-fast rolling crust.
          var playDrag = Math.exp(-SKY_SLIME_PLAY_DRAG * (1 - b.wet) * h);
          b.vx = flowX + (b.vx - flowX) * playDrag;
          b.spin *= playDrag;
        }
        b.vy = skySlimeClamp(b.vy, -1000, 1000);
        b.vx = skySlimeClamp(b.vx, -1000, 1000);
        b.x += b.vx * h; b.y += b.vy * h;
        skySlimeTerrain(b);
        var contactX = player.x, contactY = player.y, contactVX = player.vx, contactVY = player.vy;
        var landingContact = skySlimeRigContact(b, player.x, player.y);
        skySlimePlayer(b, player.x, player.y,
          rigVX + (player.vx || 0) - impulseVX, rigVY + (player.vy || 0) - impulseVY);
        // Keep recoil in every momentum solve. Only a guest beneath the
        // tracks carries it into this frame's remaining motion; dribbling
        // applies its recoil on the next flight update, as it did before.
        if (landingContact && landingContact.ny > 0.000001) {
          motionVX += (player.vx || 0) - (contactVX || 0);
          motionVY += (player.vy || 0) - (contactVY || 0);
        }
        if (player.x !== contactX || player.y !== contactY ||
            player.vx !== contactVX || player.vy !== contactVY) rigTouched = true;
        if (typeof surfaceSlimeRockContact === 'function') surfaceSlimeRockContact(b, h);
        skySlimeTerrain(b);
        if (b._ground && Math.abs(b.vy) < 12) {
          var rolling = (b._rollingDrag || 34) * h;
          // Extra grip arrests fast rolls; gentle nudges and jet wash can
          // still move a slow guest with the original ground resistance.
          if (b.playing) rolling *= 1 + (SKY_SLIME_PLAY_ROLL_GRIP - 1) *
            skySlimeClamp((Math.abs(b.vx) - 35) / 85, 0, 1);
          b.vx -= skySlimeClamp(b.vx, -rolling, rolling);
          b.spin = b.vx / b.r;
        }
        b.settled = (b._ground || b.wet > 0.18) && Math.hypot(b.vx, b.vy) < 22;
        b.angle += b.spin * h;
        b.spin *= Math.exp(-(b.wet * 2 + 0.015) * h);
        skySlimeExpression(b, h);
      }
      skySlimeBodies();
      for (var contact = 0; contact < skySlimes.length; contact++) skySlimeTerrain(skySlimes[contact]);
    }
    if (!rigTouched) { player.x = rigX; player.y = rigY; }
    // Preserve the sprite's existing lag through both separation and the
    // remaining recoil movement, without snapping it to the logical rig.
    if (isFinite(renderX)) player.renderX = renderX + player.x - rigX;
    if (isFinite(renderY)) player.renderY = renderY + player.y - rigY;
    skySlimeRigLast = { x: player.x, y: player.y };
  }

  function skySlimeCrustPlates(s) {
    if (s._plates) return s._plates;
    var plates = [];
    var random = (Math.floor(s.seed * 2147483646) + 1) >>> 0;
    function next() { random = (Math.imul(random, 1664525) + 1013904223) >>> 0; return random / 4294967296; }
    var sites = [];
    for (var row = -2; row <= 2; row++) for (var col = -2; col <= 2; col++) {
      sites.push({ x: col * 30 + (next() - 0.5) * 22,
        y: row * 30 + (next() - 0.5) * 22 });
    }
    for (var i = 0; i < sites.length; i++) {
      var site = sites[i], points = [{x:-80,y:-80},{x:80,y:-80},{x:80,y:80},{x:-80,y:80}];
      // Intersect bisector half-planes to make uneven, fitted crust plates.
      // Independent seams avoid a regular wheel/spoke pattern around the eye.
      for (var k = 0; k < sites.length && points.length; k++) {
        if (k === i) continue;
        var other = sites[k], nx = other.x - site.x, ny = other.y - site.y;
        var edge = (other.x * other.x + other.y * other.y - site.x * site.x - site.y * site.y) / 2;
        var clipped = [];
        for (var j = 0; j < points.length; j++) {
          var a = points[j], b = points[(j + 1) % points.length];
          var da = a.x * nx + a.y * ny - edge, db = b.x * nx + b.y * ny - edge;
          if (da <= 0) clipped.push(a);
          if ((da < 0) !== (db < 0)) {
            var t = da / (da - db);
            clipped.push({x:a.x + (b.x - a.x) * t,y:a.y + (b.y - a.y) * t});
          }
        }
        points = clipped;
      }
      // Trim the actual scale geometry to the skin, including flakes.
      for (var side = 0; side < 32 && points.length; side++) {
        var angle = (side + 0.5) * Math.PI * 2 / 32, nx = Math.cos(angle), ny = Math.sin(angle);
        var clipped = [];
        for (var j = 0; j < points.length; j++) {
          var a = points[j], b = points[(j + 1) % points.length];
          var da = a.x * nx + a.y * ny - 60, db = b.x * nx + b.y * ny - 60;
          if (da <= 0) clipped.push(a);
          if ((da < 0) !== (db < 0)) { var t = da / (da - db); clipped.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }); }
        }
        points = clipped;
      }
      if (points.length < 3) continue;
      var centerX = 0, centerY = 0;
      for (var j = 0; j < points.length; j++) { centerX += points[j].x; centerY += points[j].y; }
      plates.push({ points: points, x: centerX / points.length, y: centerY / points.length,
        tone: 2 + Math.floor(next() * 3), tough: next() });
    }
    s._plates = plates; return plates;
  }

  function skySlimeCrust(s) {
    if (s._crust) return s._crust;
    var sprite = document.createElement('canvas'); sprite.width = sprite.height = 128;
    var c = sprite.getContext('2d'); c.translate(64, 64);
    c.beginPath(); c.arc(0, 0, 60, 0, Math.PI * 2); c.clip();
    c.fillStyle = SKY_SLIME_RAMP[1]; c.fillRect(-64, -64, 128, 128);
    var plates = skySlimeCrustPlates(s);
    for (var i = 0; i < plates.length; i++) skySlimeDrawPlate(c, plates[i]);
    var random = (Math.floor(s.seed * 2147483646) + 1) >>> 0;
    function next() { random = (Math.imul(random, 1664525) + 1013904223) >>> 0; return random / 4294967296; }
    for (var f = 0; f < 27; f++) {
      var a = next() * Math.PI * 2, d = Math.sqrt(next()) * 58;
      var x = Math.cos(a) * d, y = Math.sin(a) * d, size = 1.5 + next() * 2.5;
      c.fillStyle = SKY_SLIME_RAMP[next() < 0.5 ? 2 : 5];
      c.beginPath(); c.moveTo(x, y); c.lineTo(x + size, y - 1);
      c.lineTo(x + size * 0.6, y + size * 0.55); c.closePath(); c.fill();
    }
    s._crust = sprite; return sprite;
  }

  function skySlimeDrawPlate(c, plate, wet) {
    var points = plate.points;
    c.beginPath(); c.moveTo(points[0].x, points[0].y);
    for (var p = 1; p < points.length; p++) c.lineTo(points[p].x, points[p].y);
    c.closePath(); c.fillStyle = SKY_SLIME_RAMP[plate.tone]; c.fill();
    if (wet > 0) {
      c.save(); c.globalAlpha *= wet * 0.25; c.fillStyle = SKY_SLIME_RAMP[0]; c.fill(); c.restore();
    }
    c.strokeStyle = SKY_SLIME_RAMP[1]; c.lineWidth = 1.4; c.stroke();
    c.beginPath(); c.moveTo(points[0].x + 0.7, points[0].y - 0.7);
    c.lineTo(points[1].x + 0.7, points[1].y - 0.7);
    c.strokeStyle = SKY_SLIME_RAMP[Math.min(5, plate.tone + 1)]; c.lineWidth = 0.9; c.stroke();
  }
  function skySlimeDrawBody(s) {
    if (ENABLE_JELLO && s.bathed) { surfaceSlimeDrawGuest(s); return; }
    if (!ENABLE_JELLO || !s._bathSkin) { skySlimeDrawRockBody(s); return; }
    // Opaque islands peel off an already soft core. No whole-body crossfade.
    surfaceSlimeDrawGuest(s, true);
    var plates = skySlimeCrustPlates(s);
    ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.angle); ctx.scale(s.r / 60, s.r / 60);
    ctx.beginPath(); ctx.arc(0, 0, 60, 0, Math.PI * 2); ctx.clip();
    for (var i = 0; i < plates.length; i++) {
      var patch = s._bathSkin[i], plate = plates[i]; if (patch.peel >= 1) continue;
      var lift = skySlimeClamp((patch.peel - 0.12) / 0.88, 0, 1);
      ctx.save(); ctx.translate(plate.x, plate.y);
      ctx.rotate((plate.tough - 0.5) * lift * 0.7);
      // The curling free edge shrinks toward its attached hinge, leaving
      // broad gel gaps while neighboring scales remain solid and fitted.
      ctx.scale(1 - lift * 0.80, 1 - lift * 0.55); ctx.translate(-plate.x, -plate.y);
      skySlimeDrawPlate(ctx, plate, patch.wet);
      ctx.restore();
    }
    ctx.restore();
    ctx.save(); ctx.translate(s.x, s.y); skySlimeDrawRockEye(s); ctx.restore();
  }

  function skySlimeDrawRockBody(s) {
    var squash = skySlimeClamp(s.squash || 0, -0.055, 0.115);
    var angle = Math.atan2(s._impactNY === undefined ? -1 : s._impactNY, s._impactNX || 0) + Math.PI / 2;
    ctx.save();
    var support = s.r * Math.hypot((1 + squash) * Math.sin(angle), Math.cos(angle) / (1 + squash));
    ctx.translate(s.x, s.y + (s._ground ? s.r - support : 0));
    ctx.rotate(angle); ctx.scale(1 + squash, 1 / (1 + squash)); ctx.rotate(-angle);
    ctx.save(); ctx.rotate(s.angle);
    ctx.drawImage(skySlimeCrust(s), -s.r * 64 / 60, -s.r * 64 / 60, s.r * 128 / 60, s.r * 128 / 60);
    ctx.restore();
    // Lighting stays in world space while the crust rolls underneath it.
    var shade = ctx.createLinearGradient(-s.r * 0.7, -s.r, s.r * 0.7, s.r);
    shade.addColorStop(0, 'rgba(192,184,176,0.16)');
    shade.addColorStop(0.45, 'rgba(37,35,32,0)');
    shade.addColorStop(1, 'rgba(37,35,32,0.48)');
    ctx.beginPath(); ctx.arc(0, 0, s.r, 0, Math.PI * 2);
    ctx.fillStyle = shade; ctx.fill();
    ctx.strokeStyle = SKY_SLIME_RAMP[0]; ctx.lineWidth = 1; ctx.stroke();
    skySlimeDrawRockEye(s);
    ctx.restore();
  }
  function skySlimeDrawRockEye(s) {
    // The whole craft eye briefly pinches into a cartoon crease. A fast
    // close and softer reopen read as a blink without adding a fleshy lid.
    var ex = -s.r * 0.055, ey = -s.r * 0.08, er = s.r * s.eyeSize;
    var shut = 0;
    if (s.blink > 0) {
      var elapsed = 0.16 - s.blink;
      shut = elapsed < 0.045 ? elapsed / 0.045 : elapsed < 0.065 ? 1 : s.blink / 0.095;
      shut = skySlimeClamp(shut, 0, 1); shut = shut * shut * (3 - 2 * shut);
    }
    if (shut > 0.9) {
      ctx.strokeStyle = SKY_SLIME_RAMP[0]; ctx.lineWidth = 1.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(ex - er * 0.78, ey);
      ctx.quadraticCurveTo(ex, ey + er * 0.2, ex + er * 0.78, ey); ctx.stroke();
      return;
    }
    ctx.translate(ex, ey); ctx.scale(1, 1 - shut); ctx.translate(-ex, -ey);
    ctx.fillStyle = SKY_SLIME_RAMP[0];
    ctx.beginPath(); ctx.arc(ex + 0.5, ey + 0.9, er + 0.9, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#c0b8b0';
    ctx.beginPath(); ctx.arc(ex, ey, er + 0.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#f5f1ea';
    ctx.beginPath(); ctx.arc(ex, ey, er - 0.25, 0, Math.PI * 2); ctx.fill();
    var px = s.pupilX || 0, py = s.pupilY || 0;
    var d = Math.hypot(px, py), limit = er * 0.47;
    if (d > limit) { px *= limit / d; py *= limit / d; }
    ctx.fillStyle = SKY_SLIME_RAMP[0];
    ctx.beginPath(); ctx.arc(ex + px, ey + py, er * 0.44, 0, Math.PI * 2); ctx.fill();
  }

  // A canvas filter runs over everything the clip lets through. Unclipped, a
  // wake a few dozen pixels wide blurred the whole screen twice a frame, and
  // every arriving slime cost a third of the GPU until it landed. Clip to
  // whole pixels just past the widest blur; the wake itself is unchanged.
  function skySlimeClipWake(trail) {
    var m = ctx.getTransform(), x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (var i = 0; i < trail.length; i++) {
      var p = trail[i], w = p.r * 1.13;
      for (var c = 0; c < 4; c++) {
        var x = p.x + (c & 1 ? w : -w), y = p.y + (c & 2 ? w : -w);
        var px = m.a * x + m.c * y + m.e, py = m.b * x + m.d * y + m.f;
        if (px < x0) x0 = px; if (px > x1) x1 = px;
        if (py < y0) y0 = py; if (py > y1) y1 = py;
      }
    }
    x0 = Math.max(0, Math.floor(x0) - 12); y0 = Math.max(0, Math.floor(y0) - 12);
    x1 = Math.min(canvas.width, Math.ceil(x1) + 12); y1 = Math.min(canvas.height, Math.ceil(y1) + 12);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.beginPath(); ctx.rect(x0, y0, Math.max(0, x1 - x0), Math.max(0, y1 - y0)); ctx.clip();
    ctx.setTransform(m);
  }

  function skySlimeDraw() {
    if (typeof migrationSky === 'function') migrationSky();
    ctx.save();
    for (var i = 0; i < skySlimes.length; i++) {
      var s = skySlimes[i];
      if (!isFinite(s.x + s.y) || s.x + 120 < cam.x || s.x - 120 > cam.x + screenW ||
          s.y + 70 < cam.y || s.y - 250 > cam.y + screenH) continue;
      if (s.wet < 0.18) {
        var shadowRow = Math.floor((s.y + s.r + 0.1) / TILE), shadowCol = Math.floor(s.x / TILE);
        for (var sh = 0; sh < 9; sh++) {
          var shadowTile = tileAt(shadowRow + sh, shadowCol);
          if (shadowTile) {
            var floorY = (shadowRow + sh) * TILE;
            if (shadowTile.bore) {
              var endY = floorY + TILE;
              floorY = Math.max(floorY, s.y + s.r);
              while (floorY < endY && !skySlimeTileAt(s.x, floorY)) floorY++;
              if (floorY >= endY) continue;
            }
            var shadowNear = 1 - skySlimeClamp((floorY - s.y - s.r) / 230, 0, 1);
            ctx.globalAlpha = shadowNear * 0.24;
            ctx.fillStyle = '#282b25'; ctx.beginPath();
            ctx.ellipse(s.x, floorY + 0.6, s.r * (0.45 + shadowNear * 0.42),
              1.4 + shadowNear * 1.1, 0, 0, Math.PI * 2); ctx.fill();
            ctx.globalAlpha = 1; break;
          }
        }
      }
      var trail = s._trail;
      // Fill each wake once. Overlapping translucent line caps produce a
      // string of visible beads, especially against the pale daytime sky.
      if (trail.length > 1) {
        var first = trail[0], last = trail[trail.length - 1];
        ctx.save(); skySlimeClipWake(trail);
        for (var layer = 0; layer < 2; layer++) {
          ctx.filter = layer ? 'blur(0.6px)' : 'blur(2.8px)';
          var wake = ctx.createLinearGradient(first.x, first.y, last.x, last.y);
          wake.addColorStop(0, layer ? 'rgba(237,224,192,0)' : 'rgba(207,159,120,0)');
          wake.addColorStop(0.45, layer ? 'rgba(223,194,136,0.10)' : 'rgba(207,159,120,0.08)');
          wake.addColorStop(1, layer ? 'rgba(237,224,192,0.50)' : 'rgba(207,159,120,0.31)');
          ctx.fillStyle = wake; ctx.beginPath();
          for (var edge = 0; edge < 2; edge++) {
            for (var wt = 0; wt < trail.length; wt++) {
              var t = edge ? trail.length - 1 - wt : wt;
              var point = trail[t], before = trail[Math.max(0, t - 1)], after = trail[Math.min(trail.length - 1, t + 1)];
              var dx = after.x - before.x, dy = after.y - before.y, length = Math.hypot(dx, dy) || 1;
              var fade = skySlimeClamp(point.life / 0.5, 0, 1);
              var width = point.r * (layer ? 0.22 : 1.03) * fade *
                (1 + Math.sin(t * 0.65 + s.seed * 13) * 0.09) * (edge ? -1 : 1);
              var wx = point.x - dy / length * width, wy = point.y + dx / length * width;
              if (!edge && wt === 0) ctx.moveTo(wx, wy); else ctx.lineTo(wx, wy);
            }
          }
          ctx.closePath(); ctx.fill();
        }
        ctx.restore();
      }
      ctx.globalAlpha = 1;
      var clipped = typeof slimeClipDrillWalls === 'function' &&
        slimeClipDrillWalls(s.x - s.r, s.y - s.r, s.x + s.r, s.y + s.r);
      skySlimeDrawBody(s);
      if (clipped) ctx.restore();
    }
    for (var di = 0; di < skySlimeDust.length; di++) {
      var dust = skySlimeDust[di];
      ctx.globalAlpha = Math.min(0.65, dust.life / dust.max);
      ctx.fillStyle = SKY_SLIME_RAMP[3];
      ctx.fillRect(dust.x - dust.r, dust.y - dust.r, dust.r * 2, dust.r * 1.3);
    }
    ctx.restore();
  }
