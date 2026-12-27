  /* ---- Grille, leather bellows and poker. All use the existing boiler. ---- */
  // Tending input is transient. A new bed starts with a raised grille and
  // no attached hand. Momentum, air, ash and burning fuel use the bed save.
  var HEARTH_OPEN_ANGLE = 1.48;
  function hearthTending() {
    var bed = hearthBeds.boiler;
    if (!bed.tending) bed.tending = {
      hand: null, angle: HEARTH_OPEN_ANGLE, spin: 0, raised: true,
      fold: 0, rebound: 0, air: bed.air, embers: 0, tip: null, hot: 0, sound: 0
    };
    return bed.tending;
  }
  function hearthTendBusy() { return !!hearthTending().hand; }
  function hearthTendSqueeze() { return hearthTending().fold; }
  function hearthTendLayout(L) {
    var r = L.box, panel = L.controls;
    var end = r.x + r.w * 0.07, gap = end - (panel.x + panel.w + 15);
    var w = Math.min(153, r.w * 0.255, Math.max(46, gap));
    var h = Math.min(86, Math.max(44, w * 0.64));
    var hinge = r.y + 0.055 * r.h, span = r.h * 0.816;
    var y = hinge + span * Math.cos(hearthTending().angle);
    return {
      bellows: { x: end - w, y: r.y + r.h * 0.63 - h / 2, w: w, h: h },
      door: { x: r.x + r.w * 0.784, y: y, hinge: hinge, span: span }
    };
  }
  function hearthTendAt(p) {
    var layout = hearthTendLayout(hearthRoomLayout()), d = layout.door;
    if (Math.abs(p.x - d.x) <= 26 && Math.abs(p.y - d.y) <= 23) return 'door';
    return hearthContains(layout.bellows, p.x, p.y) ? 'bellows' : '';
  }
  function hearthTipPoint(p, r) {
    return { x: (p.x - r.x) * HEARTH_WIDTH / r.w,
      y: HEARTH_TOP + (p.y - r.y) * HEARTH_HEIGHT / r.h };
  }
  function hearthTendDown(p, id, mode) {
    if (!bathMode || bathFading || gamePaused || hearthTendBusy() || !bathMainRoomVisible()) return false;
    var t = hearthTending(), L = hearthRoomLayout(), layout = hearthTendLayout(L);
    var tool = mode === 'bellows' ? mode : hearthTendAt(p) || mode;
    if (!tool) return false;
    if (tool === 'poker') {
      var at = hearthTipPoint(p, L.box);
      if (!hearthChamberContains(at.x, at.y, 6)) return false;
      t.tip = { x: at.x, y: at.y, tx: at.x, ty: at.y, vx: 0, vy: 0, release: 0 };
    } else if (tool !== 'bellows' && tool !== 'door') return false;
    t.hand = { id: id, tool: tool, x: p.x, y: p.y, moved: false,
      angle: t.angle, aim: t.angle, span: layout.door.span,
      stroke: layout.bellows.h * 0.82, dose: 0 };
    return true;
  }
  function hearthTendMove(p, id) {
    var t = hearthTending(), h = t.hand;
    if (!h || h.id !== id) return false;
    if (!bathMode || bathFading || gamePaused) return hearthTendCancel();
    var dy = p.y - h.y;
    if (h.tool === 'poker') {
      var at = hearthTipPoint(p, hearthRoomLayout().box);
      t.tip.tx = at.x; t.tip.ty = at.y;
      if (Math.hypot(p.x - h.x, dy) > 2) h.moved = true;
    } else if (Math.abs(dy) > 4 || h.moved) {
      h.moved = true;
      if (h.tool === 'door') {
        h.aim = Math.acos(Math.max(Math.cos(HEARTH_OPEN_ANGLE), Math.min(1, Math.cos(h.angle) + dy / h.span)));
      } else {
        // A check valve delivers air only during compression. Moving the
        // lever back up reloads the bellows for another stroke in one drag.
        if (dy < 0) { h.y = p.y; dy = 0; }
        var fold = Math.min(1, dy / h.stroke), push = Math.max(0, fold - t.fold);
        t.fold = fold; t.rebound = 0;
        if (push > 0) {
          var bed = hearthBeds.boiler;
          bed.air = t.air = Math.min(1, bed.air + push * 0.82);
          h.dose += push;
          if (h.dose >= 0.22) {
            if (t.sound <= 0) {
              sfxPlay('air-pulse', { gain: 0.1 + 0.14 * fold, rate: 0.78 + 0.28 * fold });
              t.sound = 0.20;
            }
            h.dose %= 0.22;
            for (var i = 0; i < bed.chunks.length; i++) {
              var b = bed.chunks[i];
              if (b.lit && !b.held && !b.ash) hearthSparks(bed, b.x, b.y - b.r * 0.6, 1, 0.8 + t.fold);
            }
          }
        }
      }
    }
    return true;
  }
  function hearthTendUp(p, id) {
    var t = hearthTending(), h = t.hand;
    if (!h || h.id !== id) return false;
    if (!bathMode || gamePaused || bathFading) return hearthTendCancel();
    hearthTendMove(p, id);
    if (h.tool === 'door') {
      t.raised = h.moved ? h.aim > 1.01 : !t.raised;
      if (!h.moved) t.spin = t.raised ? 3 : -1;
      if (typeof bathSetNotice === 'function') {
        bathSetNotice(t.raised ? 'Grille open. More air reaches the fire.' : 'Grille lowered. The fire burns more slowly.');
        bathNoticeT = 2;
      }
    } else if (h.tool === 'bellows') {
      if (!h.moved) {
        hearthPump('boiler'); t.air = hearthBeds.boiler.air;
        t.fold = 0.86; t.rebound = 0;
        sfxPlay('air-pulse', { gain: 0.23, rate: 0.88 });
      }
    } else {
      // Finish the last short sweep even if pointerup arrives before a frame.
      if (h.moved) t.tip.release = 0.065;
      else t.tip = null;
    }
    t.hand = null;
    return true;
  }
  function hearthTendCancel() {
    if (typeof hearthBeds === 'undefined' || !hearthBeds.boiler) return false;
    var t = hearthTending(), active = !!t.hand;
    t.hand = null; t.tip = null;
    return active;
  }

  // A blunt poker on a compliant grip. Resolve impulses against the closest
  // point of the real convex hull, including rotation at the point of contact.
  function hearthPokerStep(t, bed, dt) {
    var tip = t.tip;
    tip.vx += ((tip.tx - tip.x) * 1200 - tip.vx * 54) * dt;
    tip.vy += ((tip.ty - tip.y) * 1200 - tip.vy * 54) * dt;
    var scale = Math.min(1, 1040 / Math.max(1, Math.hypot(tip.vx, tip.vy)));
    tip.vx *= scale; tip.vy *= scale;
    tip.x += tip.vx * dt; tip.y += tip.vy * dt;
    hearthContainAsh(bed, tip, 9);
    var speed = Math.hypot(tip.vx, tip.vy);
    if (speed < 3) return;
    for (var i = 0; i < bed.chunks.length; i++) {
      var b = bed.chunks[i];
      if (b.held || Math.hypot(b.x - tip.x, b.y - tip.y) > b.r + 12) continue;
      var hull = hearthWorldHull(b), best = Infinity, px, py, inside = true;
      for (var j = 0; j < hull.length; j++) {
        var a = hull[j], end = hull[(j + 1) % hull.length];
        var dx = end[0] - a[0], dy = end[1] - a[1], tx = tip.x - a[0], ty = tip.y - a[1];
        if (tx * dy > ty * dx) inside = false;
        var u = Math.max(0, Math.min(1, (dx * tx + dy * ty) / Math.max(1e-9, dx * dx + dy * dy)));
        var distance = Math.hypot(dx * u - tx, dy * u - ty);
        if (distance < best) { best = distance; px = a[0] + dx * u; py = a[1] + dy * u; }
      }
      if (!inside && best > 12) continue;
      // Pressing directly on a lump gives the player a purchase for a shove.
      var nx = inside || best < 0.01 ? tip.vx / speed : (px - tip.x) / best;
      var ny = inside || best < 0.01 ? tip.vy / speed : (py - tip.y) / best;
      var arm = (px - b.x) * ny - (py - b.y) * nx;
      var closing = (tip.vx - b.vx) * nx + (tip.vy - b.vy) * ny - b.spin * arm;
      if (closing <= 0) continue;
      var impulse = Math.min(380, closing * 1.08) / (0.65 + b.invMass + arm * arm * b.invInertia);
      b.vx += impulse * nx * b.invMass; b.vy += impulse * ny * b.invMass;
      b.spin += impulse * arm * b.invInertia;
      tip.vx -= impulse * nx * 0.65; tip.vy -= impulse * ny * 0.65;
      if (b.heat > t.hot) t.hot += (b.heat - t.hot) * 0.42;
      if (closing > 48 && t.sound <= 0) {
        if (b.lit) hearthSparks(bed, px, py, 4, Math.min(1.5, closing / 185));
        sfxPlay('amb-oneshot-metal-tick', { gain: 0.26, rate: 1.15 }); t.sound = 0.12;
      }
    }
    for (var k = 0; k < bed.ash.length; k++) {
      var g = bed.ash[k];
      if (Math.hypot(g.x - tip.x, g.y - tip.y) >= 14) continue;
      g.vx += (tip.vx * 0.34 - g.vx) * 0.42;
      g.vy += (Math.min(-36, tip.vy * 0.28) - g.vy) * 0.42;
    }
  }
  function hearthTendTick(dt) {
    if (!(dt > 0) || !isFinite(dt) || gamePaused) return;
    var bed = hearthBeds.boiler, t = hearthTending();
    if (!bathMode || bathFading) hearthTendCancel();
    var h = t.hand, holding = h && h.tool === 'door', squeezing = h && h.tool === 'bellows';
    dt = Math.min(0.1, dt);
    if (bed.air - t.air > 0.10 && !squeezing) { t.fold = 0.86; t.rebound = 0; }
    var steps = Math.ceil(dt * 120), step = dt / steps;
    t.hot *= Math.exp(-dt * 0.72);
    t.sound = Math.max(0, t.sound - dt);
    for (var n = 0; n < steps; n++) {
      // Gravity lowers the iron leaf. A sprung catch holds it above the grate.
      if (holding || t.raised) {
        var aim = holding ? h.aim : HEARTH_OPEN_ANGLE;
        t.spin += ((aim - t.angle) * (holding ? 510 : 144) - t.spin * (holding ? 32 : 15)) * step;
      } else t.spin -= (23 * Math.sin(t.angle) + 3.6 * t.spin) * step;
      t.angle += t.spin * step;
      if (t.angle <= 0 || t.angle >= HEARTH_OPEN_ANGLE) {
        if (Math.abs(t.spin) > 0.85 && bathMode && t.sound <= 0) {
          sfxPlay('footstep-metal', { gain: Math.min(0.4, Math.abs(t.spin) * 0.08), rate: 0.73 });
          t.sound = 0.13;
        }
        t.angle = Math.max(0, Math.min(HEARTH_OPEN_ANGLE, t.angle));
        t.spin *= Math.abs(t.spin) > 0.3 ? -0.17 : 0;
      }
      if (!squeezing && t.fold > 0) {
        t.rebound -= (t.fold * 170 + t.rebound * 17) * step;
        t.fold = Math.max(0, t.fold + t.rebound * step);
      }
      if (t.tip && (t.tip.release > 0 || (h && h.tool === 'poker' && h.moved))) {
        hearthPokerStep(t, bed, step);
        if (t.tip.release > 0 && (t.tip.release -= step) <= 0) t.tip = null;
      }
    }
    // The perforated leaf restricts the real supply but never seals the room.
    var open = (1 - Math.cos(t.angle)) / (1 - Math.cos(HEARTH_OPEN_ANGLE));
    if (typeof hearthFireDamper !== 'undefined') hearthFireDamper = 0.48 + 0.52 * open;
    bed.air *= Math.exp(-dt * (1 - open) * 0.75); t.air = bed.air;
    if (!bathMode || bathFading) return;
    // Real reaction and draught loft occasional glowing particles even when
    // the player isn't striking. Use the same bounded pool as impact sparks.
    for (var i = 0; i < bed.chunks.length; i++) {
      var b = bed.chunks[i];
      if (b.held || !b.lit || b.ash || b.heat < 0.15) continue;
      t.embers += dt * (b.fuelShare || 1) * b.heat * (0.7 + (b.reaction || 0) * 2 + 3 * bed.air);
      if (t.embers >= 1) {
        t.embers -= 1;
        hearthSparks(bed, b.x + (hearthSeed(bed.sparkId) - 0.5) * b.r, b.y - b.r * 0.55, 1, 0.8 + bed.air);
      }
    }
  }

  // Fixed ironwork and bellows sit in the wall plane. The moving ironwork
  // is drawn over the separate flame canvas with the other handheld tools.
  function hearthTendDraw(c, L) {
    if (!bathMainRoomVisible()) return;
    var t = hearthTending(), r = hearthTendLayout(L).bellows;
    if (typeof bathThermal !== 'undefined' && bathThermal.copperC > 20) {
      var f = BATH_FLOORS[0], curve = bathTubCurve(f, f.tubs[0]);
      c.save(); c.scale(worldScale, worldScale); c.translate(-cam.x, -cam.y);
      var line = c.createLinearGradient(curve.x0, 0, curve.x1, 0);
      for (var i = 0; i < 12; i++) {
        var temp = bathThermal.copper[i], heat = Math.min(1, Math.max(0, (temp - 27) / 28));
        line.addColorStop((i + 0.5) / 12, hearthArtColor(temp > 66 ? '#fff1a8' : '#ff8b3d', heat * 0.94));
      }
      // Reflect the changing temperature of the metal only on its exposed
      // inner and outer bevels. Preserve the straps, seal and water colour.
      bathRimBand(c, curve, 2, 5, line); bathRimBand(c, curve, 18, 20, line);
      c.restore();
    }
    var hot = !!(t.hand && t.hand.tool === 'bellows');
    var hover = !hot && hearthHand.visible && !bathToolTouchControls() && hearthContains(r, hearthHand.x, hearthHand.y);
    c.save(); c.translate(r.x, r.y); c.scale(r.w / 112, r.h / 72);
    var fold = t.fold, angle = 0.42 - 0.37 * fold;
    // A fixed iron nozzle and pivot. The leather folds between two real
    // lever positions so the displaced volume is visible through the stroke.
    // A small timber shelf and two cast feet seat the bellows in the wall.
    c.fillStyle = 'rgba(8,12,15,.5)'; hearthChamfer(c, 1, 58, 96, 13, 3); c.fill();
    c.fillStyle = '#160f12'; hearthChamfer(c, 1, 54, 95, 12, 3); c.fill();
    c.fillStyle = '#663b27'; c.fillRect(3, 56, 91, 8);
    c.fillStyle = '#d18a53'; c.fillRect(3, 56, 91, 2);
    c.fillStyle = '#3f211c'; c.fillRect(9, 61, 77, 1);
    c.fillStyle = BLD.outline; c.fillRect(80, 35, 35, 15);
    c.fillStyle = '#56646b'; c.fillRect(83, 37, 31, 10);
    c.fillStyle = '#9eaca6'; c.fillRect(84, 38, 29, 2);
    c.fillStyle = '#27353b'; c.fillRect(83, 44, 31, 3);
    c.fillStyle = BLD.goldDark; c.fillRect(99, 34, 7, 17);
    c.fillStyle = BLD.goldBright; c.fillRect(100, 36, 2, 7);
    for (var k = 0; k < 2; k++) {
      c.fillStyle = '#1b2025'; c.fillRect(9 + 68*k, 57, 11, 12);
      c.fillStyle = '#815033'; c.fillRect(10 + 68*k, 58, 9, 10);
      c.fillStyle = '#edba74'; c.fillRect(10 + 68*k, 58, 9, 1.5);
      hearthIronBolt(c, 14.5 + 68*k, 63, 2.6);
    }
    c.translate(90, 45); c.lineJoin = 'round';
    var leather = c.createLinearGradient(-71, 0, -6, 0);
    leather.addColorStop(0,'#7e3929'); leather.addColorStop(0.17,'#b15c39');
    leather.addColorStop(0.65,'#7a3024'); leather.addColorStop(1,'#341e1b');
    for (var j = 0; j < 4; j++) {
      var f0 = j / 4, f1 = (j + 1) / 4, left0 = -66 + Math.sin(f0 * angle) * 6;
      var left1 = -66 + Math.sin(f1 * angle) * 6;
      var top = 5 - f1 * (11 + 66 * Math.sin(angle)), bottom = 5 - f0 * (11 + 66 * Math.sin(angle));
      c.beginPath(); c.moveTo(-6, 4 - f0 * 9); c.lineTo(left0, bottom);
      c.lineTo(left0 - 4, (top + bottom) / 2); c.lineTo(left1, top);
      c.lineTo(-6, 4 - f1 * 9); c.closePath();
      c.fillStyle = leather; c.fill();
      c.strokeStyle = '#28140f'; c.lineWidth = 1.6; c.stroke();
      c.strokeStyle = '#f39d65'; c.lineWidth = 1;
      c.beginPath(); c.moveTo(left1, top + 1.2); c.lineTo(-27, 5 - f1 * 16); c.stroke();
    }
    for (var side = 0; side < 2; side++) {
      c.save();
      if (side) c.rotate(angle);
      c.translate(-85, side ? -10 : 4);
      hearthChamfer(c, 0, 0, 88, 9, 2);
      c.fillStyle = '#a96134'; c.fill();
      c.strokeStyle = BLD.outline; c.lineWidth = 3; c.stroke();
      c.fillStyle = side && (hover || hot) ? '#adf9e2' : '#f6c481'; c.fillRect(3, 1, 81, side && (hover || hot) ? 3 : 1.5);
      c.fillStyle = '#71351f'; c.fillRect(5, 6, 75, 2);
      for (var j = 0; j < 2; j++) {
        var at = j ? 69 : 13;
        c.fillStyle = BLD.outline; c.fillRect(at, -1, 7, 11);
        c.fillStyle = BLD.goldDark; c.fillRect(at + 1, 0, 5, 9);
        c.fillStyle = BLD.goldPale; c.fillRect(at + 2, 1, 2, 3);
      }
      c.restore();
    }
    c.fillStyle = '#e2a255'; c.beginPath(); c.arc(0,0,8.7,0,Math.PI*2); c.fill();
    hearthIronBolt(c, 0, 0, 6.4);
    c.restore();
  }

  function hearthTendForeground(c, L) {
    if (!bathMainRoomVisible()) return;
    var t = hearthTending(), d = hearthTendLayout(L).door, r = L.box;
    var s = Math.max(0.52, Math.min(1.3, r.w / 720));
    var top = d.hinge, foot = d.y, extent = r.w * 0.328;
    var cx = r.x + r.w / 2, bar = extent * (1 - 0.08 * Math.cos(t.angle));
    var handle = !!(t.hand && t.hand.tool === 'door') || (hearthHand.visible && !bathToolTouchControls() &&
      Math.abs(hearthHand.x - d.x) <= 26 && Math.abs(hearthHand.y - foot) <= 23);
    c.save(); c.lineJoin = 'round'; c.lineCap = 'round';
    // Suspension straps meet the copper on the same curve as the fire.
    var f = BATH_FLOORS[0], bowl = bathTubCurve(f, f.tubs[0]);
    for (var side = -1; side <= 1; side += 2) {
      var x = cx + extent * side, rimX = cam.x + x / worldScale;
      var upper = (bowl.y0 + bowl.depthAt(rimX) + 22 - cam.y) * worldScale;
      var width = 13 * s;
      c.fillStyle = BLD.outline; c.fillRect(x - width/2, upper, width, top - upper + 1);
      c.fillStyle = '#30404a'; c.fillRect(x - 4*s, upper + 2*s, 8*s, top - upper);
      c.fillStyle = '#868e86'; c.fillRect(x - 4*s, upper + 2*s, 1.6*s, top - upper);
      c.fillStyle = '#9b6035'; c.fillRect(x - 6*s, upper + 2*s, 12*s, 10*s);
      c.fillStyle = '#efbd79'; c.fillRect(x - 6*s, upper + 2*s, 12*s, 2*s);
      hearthIronBolt(c, x, upper + 7*s, 2.8*s);
    }
    // The raised leaf foreshortens against the hinge axle, leaving the
    // moving fuel visible. Leave a generous opening in front of the coals.
    for (var pass = 0; pass < 3; pass++) {
      var off = pass === 2 ? -1.45 * s : 0;
      c.beginPath();
      c.moveTo(cx - extent - 8 * s, top + off); c.lineTo(cx + extent + 8 * s, top + off);
      c.moveTo(cx - bar, foot + off); c.lineTo(cx + bar, foot + off);
      for (var j = -5; j <= 5; j++) {
        if (!j) continue;
        c.moveTo(cx + extent * j / 5 + off, top); c.lineTo(cx + bar * j / 5 + off, foot);
      }
      c.strokeStyle = pass === 0 ? '#0e1014' : pass === 1 ? '#34414a' : '#9c9983';
      c.lineWidth = (pass === 0 ? 6.6 : pass === 1 ? 4.2 : 1) * s; c.stroke();
    }
    for (var side = -1; side <= 1; side += 2) {
      var x = cx + extent * side;
      c.fillStyle = BLD.outline; c.fillRect(x - 10 * s, top - 7 * s, 20 * s, 13 * s);
      c.fillStyle = '#754527'; c.fillRect(x - 9 * s, top - 6 * s, 18 * s, 11 * s);
      c.fillStyle = '#dea463'; c.fillRect(x - 8 * s, top - 5 * s, 16 * s, 2 * s);
      hearthIronBolt(c, x, top, 3 * s);
      hearthIronBolt(c, cx + bar * side, foot, 2.6 * s);
    }
    c.save(); c.translate(d.x, foot);
    var size = Math.max(0.8, Math.min(1.1,s)); c.scale(size, size);
    c.fillStyle = BLD.outline; hearthChamfer(c, -24, -8, 48, 16, 4); c.fill();
    c.fillStyle = '#915228'; hearthChamfer(c, -22, -6, 44, 12, 3); c.fill();
    c.fillStyle = handle ? '#9cefd3' : '#edb863'; c.fillRect(-19, -5, 38, 6);
    c.fillStyle = handle ? '#d4fff1' : '#ffe0a2'; c.fillRect(-18, -5, 36, 2);
    for (var k = -1; k <= 1; k += 2) {
      c.fillStyle = '#65371e'; c.fillRect(16 * k - 3, -7, 6, 14);
      c.fillStyle = '#c58340'; c.fillRect(16 * k - 2, -6, 4, 12);
      c.fillStyle = '#ffe4a0'; c.fillRect(16 * k - 2, -5, 4, 2);
    }
    // The pull ring points toward the direction in which the door moves.
    c.scale(1, t.raised ? 1 : -1);
    c.beginPath(); c.moveTo(-10, 5); c.lineTo(-10, 12); c.quadraticCurveTo(0, 21, 10, 12); c.lineTo(10, 5);
    c.strokeStyle = BLD.outline; c.lineWidth = 7; c.stroke();
    c.strokeStyle = handle ? '#a7f5db' : '#efb561'; c.lineWidth = 3.4; c.stroke();
    c.beginPath(); c.moveTo(-4,-2); c.lineTo(0,1); c.lineTo(4,-2);
    c.strokeStyle = '#603823'; c.lineWidth = 2.2; c.stroke();
    c.restore();
    var tip = t.tip;
    var poker = hearthHand.mode === 'poker' || (typeof bathSpecial !== 'undefined' && bathSpecial === 'poker');
    if (!tip && poker && !t.hand && !handle && hearthHand.visible && !bathToolTouchControls() &&
        !hearthHand.rack && !hearthHand.silos) {
      var aim = hearthTipPoint(hearthHand, r);
      if (hearthChamberContains(aim.x, aim.y, 0)) { tip = aim; c.globalAlpha = 0.74; }
    }
    if (tip) {
      c.translate(r.x + tip.x * r.w / HEARTH_WIDTH, r.y + (tip.y - HEARTH_TOP) * r.h / HEARTH_HEIGHT);
      c.scale(s, s); c.rotate(-0.32 + Math.min(0.12, Math.max(-0.12, (tip.vy || 0) / 4800)));
      c.beginPath(); c.moveTo(126, 0); c.lineTo(0, 0); c.lineTo(-9, 6);
      c.strokeStyle = BLD.outline; c.lineWidth = 8; c.stroke();
      c.strokeStyle = '#a6a399'; c.lineWidth = 4; c.stroke();
      c.strokeStyle = '#f1dcb8'; c.lineWidth = 1; c.stroke();
      c.fillStyle = BLD.outline; hearthChamfer(c, 116, -7, 52, 14, 4); c.fill();
      c.fillStyle = BLD.woodBase; c.fillRect(119, -4, 45, 8);
      c.fillStyle = BLD.woodPale; c.fillRect(119, -3, 45, 2);
      c.fillStyle = '#52241d';
      for (var band = 127; band < 157; band += 5) c.fillRect(band, -3, 1.8, 7);
      c.fillStyle = BLD.goldBase; c.fillRect(117, -6, 6, 12); c.fillRect(158, -6, 4, 12);
      if (t.hot > 0.03) {
        c.strokeStyle = hearthArtColor('#ff8039', Math.min(1, t.hot * 1.5));
        c.lineWidth = 4; c.beginPath(); c.moveTo(24, 0); c.lineTo(0, 0); c.lineTo(-9, 6); c.stroke();
      }
    }
    c.restore();
  }
