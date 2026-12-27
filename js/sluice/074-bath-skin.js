  /* ---- Wet crust: local peeling and the exposed, uneven gel boundary ---- */
  var bathSkinFlakes = [];

  function bathSkinInit(g, saved) {
    var plates = skySlimeCrustPlates(g.s);
    g.skin = plates.map(function (plate, i) {
      var src = saved && saved[i];
      var wet = src ? skySlimeClamp(Number(src.wet) || 0, 0, 1) : g.soak / BATH_VISIT.seconds;
      var peel = src ? skySlimeClamp(Number(src.peel) || 0, 0, 1) : bathSkinPeel(plate, wet);
      return { wet: wet, peel: peel };
    });
    g.s._bathSkin = g.skin;
    g.s._bathMorph = g.skin.reduce(function (sum, patch) { return sum + patch.peel; }, 0) / Math.max(1, g.skin.length);
  }
  function bathSkinPeel(plate, wet) {
    return skySlimeClamp((wet - 0.05 - plate.tough * 0.16) / (0.32 + plate.tough * 0.30), 0, 1);
  }
  function bathSkinTick(g, dt, earning) {
    if (!g.skin) bathSkinInit(g);
    var s = g.s, plates = skySlimeCrustPlates(s), ca = Math.cos(s.angle), sa = Math.sin(s.angle);
    var total = 0, line = s._bathLine === undefined ? bathWaterline() : s._bathLine;
    for (var i = 0; i < g.skin.length; i++) {
      var patch = g.skin[i], plate = plates[i], before = patch.peel;
      if (earning && patch.peel < 1) {
        var y = s.y + (plate.x * sa + plate.y * ca) * s.r / 60;
        var immersed = skySlimeClamp((y - line + 3) / 6, 0, 1);
        // Soaked cracks wick water into the upper coat. The submerged plates
        // loosen first; their individual thickness leaves islands of hard skin.
        var wick = 0.33 + 0.90 * skySlimeClamp((g.soak / BATH_VISIT.seconds - 0.12) / 0.60, 0, 1);
        // Thin plates can lift in the first few seconds. Dense mineral
        // islands resist saturation, even on a completely submerged guest.
        var uptake = Math.max(wick, 1.8 - 0.92 * plate.tough);
        var fissure = s._person && s._person.kind === 3 ? 1.16 : 1;
        patch.wet = Math.min(1, patch.wet + dt / BATH_VISIT.seconds * fissure * (wick + immersed * (uptake - wick)));
        patch.peel = Math.max(before, bathSkinPeel(plate, patch.wet));
        if (before < 1 && patch.peel >= 1 && bathMode) bathSkinDetach(s, plate);
      }
      total += patch.peel;
    }
    s._bathMorph = total / Math.max(1, g.skin.length);
  }
  function bathGuestSoakTick(g, dt) {
    var held = bathTool.held === g;
    var ready = g.loft && typeof bathLoftReady === 'function' ? bathLoftReady(g) : bathCanServe();
    var earning = !g.paid && !held && g.s.wet > 0.25 && ready;
    var extra = g.person ? Math.min(dt * 1.4, g.person.cleaned || 0) : 0;
    if (g.person) g.person.cleaned = 0;
    if (earning) { g.served = true; g.soak = Math.min(BATH_VISIT.seconds, g.soak + dt + extra); }
    // Water wicks through worked fissures faster. Keep the skin and
    // timer together even if the player only cleans the underside.
    bathSkinTick(g, dt + extra, earning);
    if (!g.paid && g.soak >= BATH_VISIT.seconds && g.s._bathMorph >= 0.999) bathFinishGuest(g);
  }
  function bathSkinDetach(s, plate) {
    var ca = Math.cos(s.angle), sa = Math.sin(s.angle), scale = s.r / 60;
    var dx = (plate.x * ca - plate.y * sa) * scale, dy = (plate.x * sa + plate.y * ca) * scale;
    if (s._person && bathMode) {
      if (s.wet > 0.04)
        bathMoteBurst(s.x + dx, s.y + dy, s.vx, s.vy, 5, 'dust');
      if (!s._person.pop) {
        sfxPlay(s._person.kind === 3 ? 'debris' : 'jello-slap',
          { gain: 0.1 + plate.tough * 0.1, rate: 1.27 - 0.28 * plate.tough });
        s._person.pop = 0.12;
      }
    }
    if (bathSkinFlakes.length >= 72) bathSkinFlakes.shift();
    bathSkinFlakes.push({ x: s.x + dx, y: s.y + dy, vx: s.vx * 0.25 + dx * 1.4,
      vy: s.vy * 0.15 + dy * 0.6 - 8, angle: s.angle, spin: (plate.tough - 0.5) * 3,
      tone: plate.tone, life: 7, points: plate.points.map(function (p) {
        return { x: (p.x - plate.x) * scale * 0.7, y: (p.y - plate.y) * scale * 0.7 };
      }) });
  }
  function bathSkinFlakeTick(dt) {
    if (!bathSkinFlakes.length) return;
    var c = bathTubCurve(BATH_FLOORS[0], BATH_FLOORS[0].tubs[0]), line = bathWaterline();
    for (var i = bathSkinFlakes.length - 1; i >= 0; i--) {
      var f = bathSkinFlakes[i]; f.life -= dt;
      if (f.life <= 0) { bathSkinFlakes.splice(i, 1); continue; }
      var wet = bathWater > 0 && f.y > line && f.x > c.x0 && f.x < c.x1;
      var cell = wet && typeof bathThermalIndex === 'function' ? bathThermalIndex(f.x, f.y) : -1;
      if (cell >= 0) {
        f.vx += bathThermal.vx[cell] * dt * 1.4;
        f.vy += bathThermal.vy[cell] * dt * 0.9;
      }
      f.vy += (wet ? 28 : SKY_SLIME_GRAVITY) * dt;
      f.vx *= Math.exp(-dt * (wet ? 2.5 : 0.2)); f.vy *= Math.exp(-dt * (wet ? 2 : 0.1));
      var q = bathToolProject(f.x + f.vx * dt, f.y + f.vy * dt, f.vx, f.vy, 2);
      f.x = q[0]; f.y = q[1]; f.vx = q[2]; f.vy = q[3]; f.angle += f.spin * dt;
    }
  }
  function bathSkinDrawFlakes(c) {
    for (var i = 0; i < bathSkinFlakes.length; i++) {
      var f = bathSkinFlakes[i];
      c.save(); c.globalAlpha *= Math.min(1, f.life); c.translate(f.x, f.y); c.rotate(f.angle);
      c.beginPath();
      for (var j = 0; j < f.points.length; j++) {
        var p = f.points[j]; if (!j) c.moveTo(p.x, p.y); else c.lineTo(p.x, p.y * 0.45);
      }
      c.closePath(); c.fillStyle = SKY_SLIME_RAMP[f.tone]; c.fill();
      c.strokeStyle = SKY_SLIME_RAMP[1]; c.lineWidth = 0.6; c.stroke(); c.restore();
    }
  }
  function bathGuestContour(s, physical) {
    // Drawing applies this same transform to the whole guest, including the eye.
    var shape = physical && ENABLE_JELLO ? bathGuestShape(s) : null;
    var plates = s._bathSkin ? skySlimeCrustPlates(s) : null, pts = [], ca = Math.cos(s.angle), sa = Math.sin(s.angle);
    for (var n = 0; n < 32; n++) {
      var a = n / 32 * Math.PI * 2, dx = Math.cos(a), dy = Math.sin(a), soft = s.bathed ? 1 : 0;
      if (plates && !s.bathed) {
        var x = (dx * ca + dy * sa) * 57, y = (-dx * sa + dy * ca) * 57, best = Infinity;
        for (var i = 0; i < plates.length; i++) {
          var pdx = x - plates[i].x, pdy = y - plates[i].y, d = pdx * pdx + pdy * pdy;
          if (d < best) { best = d; soft = skySlimeClamp((s._bathSkin[i].peel - 0.45) / 0.55, 0, 1); }
        }
      }
      var radial = s.r * (1 + soft * (-0.06 + 0.045 * Math.sin(a * 3 + s.seed * 6.28) +
        0.025 * Math.cos(a * 5 - s.seed * 9) + (1 - (s._bathMorph || 0)) *
        (0.09 * Math.sin(s.age * 3.2 + a * 2) + Math.max(0, dy) * 0.07)));
      if (s._person) radial *= 1 + s._person.flex[n];
      var rx = dx * radial, ry = dy * radial, support = s._person && s._person.support;
      if (support && dy > 0) {
        var outside = Math.max(0, support.x0 - s.x - rx, s.x + rx - support.x1);
        ry = Math.min(ry + Math.min(0.9, outside / s.r) * dy * s.r, support.y - s.y + outside);
      }
      pts.push({ x: s.x + (shape ? rx * shape.xx + ry * shape.xy : rx),
        y: s.y + (shape ? rx * shape.xy + ry * shape.yy : ry) });
    }
    return pts;
  }
  function bathGuestBoundary(s, oldContour, dt) {
    var contour = bathGuestContour(s, true), pts = [], hw = 0, hh = 0;
    for (var i = 0; i < contour.length; i++) {
      var p = contour[i], old = oldContour && oldContour[i];
      pts.push(p.x, p.y, old ? skySlimeClamp((p.x - old.x) / dt, -650, 650) : s.vx,
        old ? skySlimeClamp((p.y - old.y) / dt, -650, 650) : s.vy);
      hw = Math.max(hw, Math.abs(p.x - s.x)); hh = Math.max(hh, Math.abs(p.y - s.y));
    }
    return { x: s.x, y: s.y, hw: hw, hh: hh, vx: s.vx, vy: s.vy, mvx: s.vx, mvy: s.vy, pts: pts };
  }

  // Brush and stream both act on the plates under the contact point.
  // Scrubbing works cracks open and water carries away their loose edges.
  function bathScrubPatch(g, x, y, work, rinse) {
    var s = g.s, p = g.person;
    if (!p || !g.skin || s.bathed || !(work > 0)) return;
    var plates = skySlimeCrustPlates(s), ca = Math.cos(s.angle), sa = Math.sin(s.angle);
    var dx = x - s.x, dy = y - s.y, k = 60 / s.r;
    var u = (dx * ca + dy * sa) * k, v = (dy * ca - dx * sa) * k;
    var width = rinse ? 37 : 32, contact = false;
    for (var i = 0; i < g.skin.length; i++) {
      var patch = g.skin[i], plate = plates[i];
      if (patch.peel >= 1) continue;
      var distance = Math.hypot(plate.x - u, plate.y - v);
      if (distance > width) continue;
      var abrasion = work * (1 - distance / width) / (0.52 + plate.tough);
      var vigor = rinse ? (0.55 + patch.peel * 3.5) : 1.95 + p.memory.brushTrust * 0.55;
      patch.wet = Math.min(1, patch.wet + abrasion * vigor);
      patch.peel = Math.max(patch.peel, bathSkinPeel(plate, patch.wet));
      if (patch.peel >= 1) bathSkinDetach(s, plate);
      contact = true;
    }
    if (!contact) {
      // Polishing bare gel still shortens the last part of a soak.
      // There is no mineral dust or detached crust left to generate.
      if (!rinse && s._bathMorph > 0.65) p.cleaned = (p.cleaned || 0) + work * 0.72;
      return;
    }
    p.cleaned = (p.cleaned || 0) + work * (rinse ? 0.63 : 1.1);
    p.dust = (p.dust || 0) + work;
    if (p.dust > 0.055) {
      p.dust = 0;
      bathMoteBurst(x, y, s.vx, s.vy, 4, 'dust');
    }
  }
  function bathBrittleHit(s, nx, ny, speed) {
    if (!s._bathSkin || s.bathed) return;
    var plates = skySlimeCrustPlates(s), ca = Math.cos(s.angle), sa = Math.sin(s.angle);
    var dx = nx * ca + ny * sa, dy = ny * ca - nx * sa;
    for (var i = 0; i < plates.length; i++) {
      var patch = s._bathSkin[i], plate = plates[i];
      if (patch.peel >= 1) continue;
      var proximity = (plate.x * dx + plate.y * dy - 20) / 30;
      if (proximity <= 0) continue;
      var stress = Math.min(speed, 560) / 285 * proximity / (0.52 + plate.tough * 0.65);
      patch.peel = Math.min(1, patch.peel + stress);
      if (patch.peel === 1 && bathMode) bathSkinDetach(s, plate);
    }
  }
