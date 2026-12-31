  /* ---- Thrown charges ----
     The nose of the cab supplies a launch point, never a destination.
     Gravity, spin and the surface under each impact decide the rest.
     The blast uses the final position, even for a mid-flight tap. */
  var bombTune = {
    GRAV: 640,
    REST_SMALL: .59,    // fraction of normal speed retained on hard stone
    REST_LARGE: .54,
    FRICT: 6.2,         // ground roll drag, per second
    DRAG: .12,
    INHERIT: .80,
    TOSS_X: 148,        // px/s along the facing direction
    TOSS_UP: 222,
    FUSE_SMALL: 2.0,
    FUSE_LARGE: 2.4,
    IMPACT_V: 430,      // high-speed bundle impact fuse, 0 disables
    CHAIN: 1,
    SHAKE: 1,
    EMBERS: 1
  };
  var bombSparks = [];
  var BOMB_STEP = 1 / 240;
  var BOMB_SETTLE_V = 46;
  var BOMB_SFX_V = 61;

  // Tiny contacts die out across a shaft. The blast reaches much farther.
  function bombAudibility(x, y, radius) {
    if (bathMode || lunarActive) return 0;
    var d = Math.hypot(x - player.x - PLAYER_W / 2, y - player.y - PLAYER_H / 2);
    var a = Math.max(0, Math.min(1, (radius - d) / (radius - 3 * TILE)));
    return a * a * (3 - 2 * a);
  }

  function bombSolidAt(px, py) {
    return tileAt(Math.floor(py / TILE), Math.floor(px / TILE)) !== null;
  }

  // Sweep outward from inside the cab. A low roof or a shaft wall can
  // shorten the reach, never put a new stick on the far side of rock.
  function bombReleasePoint(b, face) {
    var x = b.x, y = b.y;
    for (var n = 1; n <= 16; n++) {
      var px = x + face * n, py = y - n * .81;
      if (bombSolidAt(px - 10.125, py - 10) || bombSolidAt(px + 10.125, py - 10) ||
          bombSolidAt(px - 10.125, py + 10) || bombSolidAt(px + 10.125, py + 10)) break;
      b.x = px; b.y = py;
    }
  }

  function bombSpawn(size) {
    var large = size === 'large', fuse = large ? bombTune.FUSE_LARGE : bombTune.FUSE_SMALL;
    var face = player.dir < 0 ? -1 : 1;
    var forward = player.vx * face * bombTune.INHERIT;
    var speed = bombTune.TOSS_X * (large ? .90 : 1);
    // A braking rig still throws ahead. A falling rig can put more
    // weight behind a lob without reversing the release into a drop.
    var carry = Math.max(-speed * .48, Math.min(156, forward));
    var rise = bombTune.TOSS_UP * (large ? .92 : 1);
    var heave = Math.max(-94, Math.min(.52 * rise, player.vy * bombTune.INHERIT * .55));
    var b = {
      x:player.x + PLAYER_W / 2, y:player.y + PLAYER_H / 2,
      vx:face * (speed + carry), vy:heave - rise,
      angle:-face * .58, angVel:face * ((large ? 8.2 : 10.6) + carry * .012),
      size:size, rad:large ? 7.5 : 4.75,
      fuseT:fuse, fuseMax:fuse, armT:0, resting:false, wet:0, sampleT:0,
      emberT:0, trail:[], lag:0, r:0, c:0
    };
    bombReleasePoint(b, face);
    // Keep a side throw useful in a one-tile gallery. Check the space
    // overhead, not the facing wall, so there is still a real bank shot.
    if (bombSolidAt(b.x, b.y - 20)) b.vy *= .38;
    liveBombs.push(b);
    sfxPlay('bomb-throw', {rate:large ? .91 : 1.08, pan:sfxPanAt(b.x)});
  }

  function bombWaterDrag(b, dt) {
    if (!b.wet || b.resting) return;
    var drag = Math.exp(-dt * b.wet * (b.size === 'large' ? 3.5 : 6));
    b.vx *= drag; b.vy *= drag; b.angVel *= drag;
  }

  function updateLiveBombs(dt) {
    if (bombSparks.length) bombSparksUpdate(dt);
    if (!liveBombs.length) return;
    var fuse = null, level = 0, urgency = 0;
    for (var i = liveBombs.length - 1; i >= 0; i--) {
      var b = liveBombs[i];
      var flying = Math.min(dt, b.fuseT);
      b.fuseT -= dt;
      if (flying > 0 && !b.boomNow) {
        var sample = bombSampleWater(b, flying);
        if (p4Fan.power) {
          var shove = p4FanForce(b.x, b.y) * flying * (b.size === 'large' ? 940 : 1570);
          if (shove > 0) {
            if (p4Fan.dy < -.12) b.resting = false;
            b.vx += p4Fan.dx * shove;
            if (!b.resting) b.vy += p4Fan.dy * shove;
          }
        }
        bombCheckBank(b, flying, sample);
        bombStep(b, flying);
      }
      if (b.fuseT < 1e-7 || b.boomNow) {
        liveBombs.splice(i, 1);
        bombBoom(b);
        continue;
      }
      bombEmbers(b, dt);
      var soon = 1 - Math.min(1, b.fuseT / 1.25);
      var strength = (.47 + .34 * soon) * (1 - .55 * b.wet) * bombAudibility(b.x, b.y, 16 * TILE);
      if (strength > level) { fuse = b; level = strength; urgency = soon; }
    }
    // Follow the most audible fuse, including a nearer charge when an
    // older stick has dropped far down a shaft. Never stack two hiss loops.
    if (fuse && level > .012) {
      sfxLoop('bomb-fuse', {gain:level, pan:sfxPanAt(fuse.x), pitch:.92 + .32 * urgency,
        filter:5200 - 4240 * fuse.wet, ramp:.071});
    } else sfxStopLoop('bomb-fuse', 22);
  }

  // Sample the actual sand/snow stack on approach. Slow grains absorb
  // more energy than stone. The slope provides a downhill deflection.
  function bombCheckBank(b, dt, sample) {
    if (!snow.active || b.wet > .24 || b.vy < 0) { b.bank = null; return; }
    if (b.resting && !sample && (!b.bank || Math.abs(b.bank.x - b.x) < 4)) return;
    if (!b.resting && b.probeT > 0) { b.probeT -= dt; return; }
    var feet = b.y + b.rad, travel = Math.max(0, b.vy * dt);
    var bed = trackProbe(feet, travel, b.x);
    b.probeT = Math.min(.045, 5 / Math.max(1, b.vy)) - dt;
    b.bank = null;
    if (!bed || bed.depth < 3 || bed.load < .33) return;
    var floor = bed.y + (b.size === 'large' ? 2 : 1);
    if (floor > feet + travel + (b.resting ? 1 : 0) ||
        bombSolidAt(b.x, floor) || bombSolidAt(b.x, floor - 2 * b.rad)) return;
    b.y = Math.max(b.y - 7, floor - b.rad);
    var speed = b.vy;
    if (speed > BOMB_SFX_V) {
      var heard = bombAudibility(b.x, b.y, 14 * TILE);
      if (heard > .04) sfxPlay('bomb-bank', {pan:sfxPanAt(b.x),
        gain:(.3 + .17 * bed.sand) * heard, rate:.76 + .36 * bed.sand});
    }
    if (!b.resting && speed > 98) {
      var spring = b.size === 'large' ? .72 : .86;
      b.vy = -speed * (.34 + bed.sand * .17) * spring;
      b.vx = b.vx * (.48 + bed.sand * .14) + speed * bed.slope * .35;
      b.angVel = b.angVel * .5 + b.vx * .035;
      return;
    }
    b.bank = {x:b.x}; b.floor = null;
    b.resting = true; b.vy = 0; b.vx *= .57;
  }

  // A fixed flight clock makes a bank shot land on the same block at
  // 15 Hz and 144 Hz. Keep the fractional time instead of rounding it
  // away at each frame. This is independent of the liquid clock.
  function bombStep(b, dt) {
    b.lag = (b.lag || 0) + dt;
    while (b.lag + 1e-9 >= BOMB_STEP && !b.boomNow) {
      b.lag -= BOMB_STEP;
      b.armT += BOMB_STEP;
      if (b.resting) bombRollOut(b, BOMB_STEP);
      else bombSubStep(b, BOMB_STEP);
      if (!b.preview) {
        bombResidentContact(b, BOMB_STEP);
        if (b.trail) bombTrailStep(b);
      }
    }
  }

  // The paper tube is a capsule. Its two rounded ends and the centre
  // share one velocity. Picking the deepest contact avoids a second
  // kick at the join between adjacent floor tiles.
  function bombTerrain(b) {
    var half = 9.5 - b.rad, u = Math.sin(b.angle) * half, v = -Math.cos(b.angle) * half;
    var c0 = Math.floor((b.x - 10) / TILE), c1 = Math.floor((b.x + 10) / TILE);
    var r0 = Math.floor((b.y - 10) / TILE), r1 = Math.floor((b.y + 10) / TILE);
    var best = b.rad * b.rad, nx = 0, ny = 0, material, row, col;
    for (var r = r0; r <= r1; r++) for (var c = c0; c <= c1; c++) {
      var cell = tileAt(r, c);
      if (!cell) continue;
      for (var i = -1; i <= 1; i++) {
        var x = b.x + i * u - c * TILE, y = b.y + i * v - r * TILE;
        var dx = x - Math.max(0, Math.min(x, TILE));
        var dy = y - Math.max(0, Math.min(y, TILE));
        var dist = dx * dx + dy * dy;
        if (dist >= best) continue;
        best = dist; nx = dx; ny = dy;
        material = cell.type || 'wall'; row = r; col = c;
      }
    }
    if (!material || best < .000001) return false;
    var d = Math.sqrt(best);
    nx /= d; ny /= d;
    b.x += nx * (b.rad - d + .001);
    b.y += ny * (b.rad - d + .001);
    var approach = -(b.vx * nx + b.vy * ny);
    if (approach <= 0) return true;
    if (b.preview) b.contact = true;
    bombImpact(b, approach, material);
    if (b.boomNow) { b.strike = {r:row,c:col}; return true; }
    var spring = (b.size === 'large' ? bombTune.REST_LARGE : bombTune.REST_SMALL);
    if (material === 'dirt') spring *= .86;
    if (ny > .66) spring *= .84;
    spring *= 1 - .67 * b.wet;
    var floor = ny < -.78;
    var tangent = b.vx * -ny + b.vy * nx;
    // Scrub the rolling component without erasing it. Only the inward
    // component is reflected. A glancing hit continues along the wall.
    var scrub = floor ? .69 : .93;
    var rebound = approach * spring;
    b.vx = nx * rebound - ny * tangent * scrub;
    b.vy = ny * rebound + nx * tangent * scrub;
    b.angVel = Math.max(-21, Math.min(21, b.angVel * .4 + .52 * tangent / b.rad));
    if (floor && (approach < BOMB_SETTLE_V || rebound < 22)) {
      b.resting = true;
      b.vy = 0;
      b.bank = null;
      b.floor = row * TILE;
    }
    return true;
  }

  function bombSubStep(b, h) {
    bombWaterDrag(b, h);
    b.vx *= Math.exp(-bombTune.DRAG * h);
    b.x += b.vx * h;
    b.y += (b.vy + .5 * bombTune.GRAV * h) * h;
    b.vy += bombTune.GRAV * h;
    b.angle += b.angVel * h;
    b.angVel *= Math.exp(-.28 * h);
    // A corner may expose a second face. Each pass removes penetration
    // without energy gain even if a spinning end touches the ground.
    if (bombTerrain(b) && !b.boomNow && !b.resting) bombTerrain(b);
  }

  function bombRollOut(b, dt) {
    var floor = b.bank ? b.y + b.rad : b.floor;
    if (!b.bank && (floor == null || !bombSolidAt(b.x, floor + .5))) {
      b.resting = false; return;
    }
    b.vx *= Math.exp(-bombTune.FRICT * (b.bank ? 2.8 : 1) * dt);
    if (Math.abs(b.vx) < 3) b.vx = 0;
    var nx = b.x + b.vx * dt, lead = nx + (b.vx > 0 ? 9.5 : -9.5);
    if (b.vx && bombSolidAt(lead, b.y)) {
      b.vx *= -.38;
    } else b.x = nx;
    if (!b.bank && (floor == null || !bombSolidAt(b.x, floor + .5))) { b.resting = false; return; }
    // Roll onto the broad side. The underside stays against the floor
    // as it flattens, instead of rotating through the supporting tile.
    var target = Math.round((b.angle - Math.PI / 2) / Math.PI) * Math.PI + Math.PI / 2;
    b.angVel = b.vx / b.rad;
    b.angle += (target - b.angle) * (1 - Math.exp(-16 * dt)) + b.angVel * dt;
    if (!b.bank) b.y = floor - b.rad - (9.5 - b.rad) * Math.abs(Math.cos(b.angle)) - .001;
  }

  function bombImpact(b, speed, material) {
    if (b.preview) return;
    // A contact fuse detonates on impact. Let the detonation own the hit.
    if (b.size === 'large' && bombTune.IMPACT_V > 0 && b.armT > .3 && speed >= bombTune.IMPACT_V) {
      b.boomNow = true;
      return;
    }
    if (speed >= BOMB_SFX_V && b.armT >= (b.nextThud || 0)) {
      b.nextThud = b.armT + .055;
      var heard = bombAudibility(b.x, b.y, 14 * TILE);
      if (heard > .04) sfxPlay(material === 'dirt' ? 'bomb-bank' : 'bomb-knock', {
        pan:sfxPanAt(b.x), gain:Math.min(.87, .11 + speed / 540) * heard,
        rate:(b.size === 'large' ? .83 : 1.13) + Math.max(0, 225 - speed) * .0009,
        jitter:.04
      });
    }
  }

  // A high-speed strike bites into the wall it hit. For a floor
  // charge use the tile supporting it, including a lip under one edge.
  function bombTarget(b) {
    var c = Math.floor(b.x / TILE), r = Math.floor(b.y / TILE);
    if (b.strike) { b.r = b.strike.r; b.c = b.strike.c; return; }
    if (tileAt(r, c) === null && getTileObj(r + 1, c)) r++;
    b.r = r; b.c = c;
  }

  function bombBoom(b) {
    if (bombAim && bombAim.charge === b) bombAim = null;
    bombTarget(b);
    detonateBomb(b);
  }

  // A tap chooses just one live fuse. Defer the actual detonation to
  // the simulation tick, so paused input can never change terrain.
  function bombUnderPointer(x, y) {
    var best = null, distance = Infinity;
    for (var i = 0; i < liveBombs.length; i++) {
      var b = liveBombs[i];
      var d = Math.hypot((b.x - cam.x) * worldScale - x, (b.y - cam.y) * worldScale - y);
      if (!b.boomNow && d < distance && d <= Math.max(isMobile ? 22 : 12, (b.rad + 4) * worldScale)) {
        best = b; distance = d;
      }
    }
    return best;
  }

  // A short trace follows the actual path, including a change of
  // direction at impact. Sample in simulation time, not display frames.
  function bombTrailStep(b) {
    if (bombQuiet()) return;
    var trail = b.trail;
    while (trail.length && b.armT - trail[0].age > .105) trail.shift();
    if (b.resting || b.wet > .25 || Math.abs(b.vx) + Math.abs(b.vy) < 110 ||
        (trail.length && b.armT - trail[trail.length - 1].age < .013)) return;
    trail.push({x:b.x, y:b.y, age:b.armT});
  }

  function drawBombFlight(b) {
    ctx.save();
    // A tightening shadow makes the height and timing of a hop legible.
    var floor = Math.ceil(b.y / TILE) * TILE;
    if (!b.wet && floor - b.y < 72 && bombSolidAt(b.x, floor + .01)) {
      var near = 1 - (floor - b.y) / 72;
      ctx.fillStyle = 'rgba(36,19,15,' + (.32 * near) + ')';
      ctx.beginPath(); ctx.ellipse(b.x, floor, 4 + 5 * near, 1 + near * .75, 0, 0, Math.PI * 2); ctx.fill();
    }
    if (b.trail) {
      ctx.strokeStyle = '#ffd68a'; ctx.lineCap = 'round';
      for (var j = 1; j < b.trail.length; j++) {
        var p = b.trail[j - 1], q = b.trail[j], fade = 1 - (b.armT - p.age) / .11;
        ctx.globalAlpha = .62 * fade;
        ctx.lineWidth = .45 + 1.2 * fade;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
      }
    }
    ctx.restore();
  }

  // ----- Fuse embers (tiny amber flecks off the burning tip) -----

  // Fuse tip in world space; rotates with the body. Local tip offsets
  // match the sprite drawings below.
  function bombFuseTip(b) {
    var lx = b.size === 'large' ? 6 : 0;
    var ly = -13;
    var ca = Math.cos(b.angle), sa = Math.sin(b.angle);
    return { x: b.x + lx * ca - ly * sa, y: b.y + lx * sa + ly * ca };
  }

  function bombEmbers(b, dt) {
    if (bombTune.EMBERS <= 0) return;
    b.emberT -= dt;
    if (b.emberT > 0 || bombSparks.length > 90) return;
    var late = 1 - b.fuseT / b.fuseMax;             // embers get busier late
    b.emberT = b.resting ? .10 - late * .06 + Math.random() * .04 : .03;
    var tip = bombFuseTip(b);
    var life = 0.2 + Math.random() * 0.2;
    bombSparks.push({
      x: tip.x, y: tip.y,
      vx: b.vx * 0.25 + (Math.random() * 2 - 1) * 28,
      vy: b.vy * 0.25 - 14 - Math.random() * 26,
      bubble: b.wet > .35,
      t: life,
      max: life
    });
  }

  function bombSparksUpdate(dt) {
    for (var i = bombSparks.length - 1; i >= 0; i--) {
      var s = bombSparks[i];
      s.t -= dt;
      if (s.t <= 0) { bombSparks.splice(i, 1); continue; }
      s.vy += (s.bubble ? -55 : 300) * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
    }
  }

  // ----- Rendering (world space; ctx already carries the camera transform) -----

  // Render all live charges + embers. Replaces the old static-bomb
  // renderer; same name, same 140 dispatch.
  function drawLiveBombs() {
    var quiet = bombQuiet();
    for (var i = 0; i < liveBombs.length; i++) {
      var b = liveBombs[i];
      var isLarge = b.size === 'large';
      var prog = 1 - (b.fuseT / b.fuseMax);
      // Integrate the pulse against the fuse clock. No wall-clock
      // flicker, including during a pause or at low frame rates.
      var pulse = quiet ? .25 : .5 + .5 * Math.cos((prog * 2 + prog * prog * 2) * b.fuseMax * Math.PI * 2);
      drawBombFlight(b);
      var first = b.resting && b.fuseT <= 1.2 && bombFirstFuse(i);
      if (first && !(bombAim && bombAim.charge === b && bombAim.moved)) drawBombCutGuide(b);

      // Soft danger halo, growing and quickening as the fuse runs down.
      var haloR = (isLarge ? 14 : 10) + pulse * (isLarge ? 6 : 4) + prog * 4;
      var halo = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, haloR);
      halo.addColorStop(0, 'rgba(255,80,40,' + (quiet ? .23 : .23 + pulse * .21 + prog * .21) + ')');
      halo.addColorStop(1, 'rgba(255,80,40,0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(b.x, b.y, haloR, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(b.angle);
      if (isLarge) drawBombBundle(pulse); else drawBombStick(pulse);
      ctx.restore();

    }
    drawBombSparks();
  }

  // World sprite for a small charge: one red dynamite stick in the shelf
  // icon's language (iron crimp caps, cream paper band, twine fuse with a
  // breathing ember). Local space, fuse up, ~9x18 px.
  function drawBombStick(pulse) {
    ctx.fillStyle = '#1a0a05'; ctx.fillRect(-4.5, -9.5, 9, 19);     // outline
    ctx.fillStyle = '#7a1a14'; ctx.fillRect(-3.5, -8.5, 7, 17);     // stick body
    ctx.fillStyle = '#a01a14'; ctx.fillRect(-2.5, -7.5, 5, 15);
    ctx.fillStyle = '#c83830'; ctx.fillRect(-2.5, -7.5, 1.5, 15);   // sheen edge
    ctx.fillStyle = '#2a2724'; ctx.fillRect(-4, -9, 8, 2.5);        // crimp caps
    ctx.fillStyle = '#4f4c46'; ctx.fillRect(-3.5, -8.8, 7, 1);
    ctx.fillStyle = '#2a2724'; ctx.fillRect(-4, 6.5, 8, 2.5);
    ctx.fillStyle = '#e8d098'; ctx.fillRect(-4, -1.5, 8, 3);        // paper band
    ctx.fillStyle = '#bfa46a'; ctx.fillRect(-4, 1, 8, 0.6);
    ctx.fillStyle = '#5e3e22'; ctx.fillRect(-0.75, -13, 1.5, 4.5);  // twine fuse
    ctx.fillStyle = pulse > 0.5 ? '#fff0b0' : '#ffd060';            // ember
    ctx.fillRect(-1, -14.5, 2, 2);
  }

  // World sprite for a large charge: the shelf icon's 3-stick bundle with
  // twine bands and the brass detonator clip. Local space, fuse up,
  // ~15x19 px.
  function drawBombBundle(pulse) {
    ctx.fillStyle = '#1a0a05'; ctx.fillRect(-7.5, -9.5, 15, 19);    // outline
    for (var di = 0; di < 3; di++) {
      var x2 = -6.5 + di * 4.5;
      ctx.fillStyle = '#7a1a14'; ctx.fillRect(x2, -8.5, 4, 17);
      ctx.fillStyle = '#a01a14'; ctx.fillRect(x2 + 0.5, -7.5, 3, 15);
      ctx.fillStyle = '#c83830'; ctx.fillRect(x2 + 0.5, -7, 1, 14);
      ctx.fillStyle = '#3a1410'; ctx.fillRect(x2, -8.5, 4, 1.5);
      ctx.fillRect(x2, 7, 4, 1.5);
    }
    ctx.fillStyle = '#3a1810'; ctx.fillRect(-7, -3.5, 14, 2.5);     // twine bands
    ctx.fillStyle = '#5e3e22'; ctx.fillRect(-7, -3.5, 14, 0.7);
    ctx.fillStyle = '#3a1810'; ctx.fillRect(-7, 2.5, 14, 2.5);
    ctx.fillStyle = '#5e3e22'; ctx.fillRect(-7, 2.5, 14, 0.7);
    ctx.fillStyle = '#1a0a05'; ctx.fillRect(-2, -12.5, 9, 4);       // brass clip
    ctx.fillStyle = '#7a5a2c'; ctx.fillRect(-1.5, -12, 8, 3);
    ctx.fillStyle = '#a07c40'; ctx.fillRect(-1.5, -12, 8, 1);
    ctx.fillStyle = '#5e3e22'; ctx.fillRect(5, -13.5, 1.5, 3);      // fuse stub
    ctx.fillStyle = pulse > 0.5 ? '#fff0b0' : '#ffd060';            // ember
    ctx.fillRect(5.5, -14.5, 2, 2);
  }

  function drawBombSparks() {
    for (var i = 0; i < bombSparks.length; i++) {
      var s = bombSparks[i];
      var a = s.t / s.max;
      if (s.bubble) {
        ctx.strokeStyle = 'rgba(182,245,255,' + a * .9 + ')';
        ctx.lineWidth = .58;
        ctx.beginPath(); ctx.arc(s.x, s.y, 1.1, 0, Math.PI * 2); ctx.stroke();
        continue;
      }
      if (a > 0.6) ctx.fillStyle = 'rgba(255,240,176,' + a.toFixed(2) + ')';
      else ctx.fillStyle = 'rgba(255,170,60,' + (a * 0.9).toFixed(2) + ')';
      ctx.fillRect(s.x - 0.75, s.y - 0.75, 1.5, 1.5);
    }
  }

  // Dev/debug handle (matches the window.__trees pattern). spawn() skips
  // the inventory on purpose; activateBomb owns the economy.
  window.__bombs = {
    count: function () { return liveBombs.length; },
    info: function () {
      var resting = 0;
      for (var i = 0; i < liveBombs.length; i++) if (liveBombs[i].resting) resting++;
      return { live: liveBombs.length, resting: resting, embers: bombSparks.length };
    },
    spawn: function (size, vx, vy) {
      bombSpawn(size === 'large' ? 'large' : 'small');
      var b = liveBombs[liveBombs.length - 1];
      if (b && typeof vx === 'number') b.vx = vx;
      if (b && typeof vy === 'number') b.vy = vy;
      return b;
    },
    boomAll: function () {
      var n = liveBombs.length;
      while (liveBombs.length) bombBoom(liveBombs.pop());
      return n;
    },
    tune: bombTune
  };
