  /* ---- Grille, leather bellows and poker. All use the existing boiler. ---- */
  // Tending input is transient. A new bed starts with a raised grille and
  // no attached hand. Momentum, air, ash and burning fuel use the bed save.
  var HEARTH_OPEN_ANGLE = 1.48, HEARTH_BELLOWS_TRAVEL = 27;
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
    var r = L.box, drum = r.drum, end = drum.x + 55*drum.sx;
    var w = Math.max(44, 54*drum.sx);
    var h = Math.max(44, 78*drum.sy);
    var hinge = r.bowl.y + 13*drum.sy, span = 71*drum.sy;
    var y = hinge + span * Math.cos(hearthTending().angle);
    return {
      bellows: { x: Math.max(0,end-w), y: Math.min(L.controls.y-h-2, drum.y+165*drum.sy-h/2), w:w, h:h },
      door: { x: drum.x + 219*drum.sx, y:y, hinge:hinge, span:span, sx:drum.sx, sy:drum.sy }
    };
  }
  function hearthWheelAt(p,d) {
    var dx = p.x - d.x, dy = p.y - d.y;
    return (Math.abs(dx) <= 22 && Math.abs(dy) <= 22) || Math.hypot(dx/d.sx, dy/d.sy) <= 21;
  }
  function hearthTendAt(p) {
    var layout = hearthTendLayout(hearthRoomLayout()), d = layout.door;
    if (hearthWheelAt(p,d)) return 'door';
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
      stroke: Math.max(16, HEARTH_BELLOWS_TRAVEL * L.box.drum.sy), dose: 0 };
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
    // Keep the nozzle coupled to the intake even when the touch target
    // grows to 44 pixels on a small phone.
    var d = L.box.drum;
    c.save(); c.translate(d.x, d.y); c.scale(d.sx, d.sy);
    c.translate(1, 126);
    hearthDrawBellows(c, t.fold, hover || hot);
    c.restore();
  }

  // Upright leather bellows. The outlet stays put while the handle,
  // cap and folds follow the actual compression of the air chamber.
  function hearthDrawBellows(c, fold, active) {
    function bar(x,y,w,h,color) {
      c.fillStyle=color; c.fillRect(x,y,w,h);
    }
    var ink='#160f16', lift=Math.round(HEARTH_BELLOWS_TRAVEL*Math.max(0,Math.min(1,fold)));
    // Copper air line into the bottom of the firebox.
    bar(37,53,32,11,ink);bar(38,54,31,9,'#763523');
    bar(38,55,31,5,'#c36636');bar(38,56,31,2,'#ffb46b');
    bar(54,51,7,15,ink);bar(55,52,5,13,'#455258');bar(55,54,5,3,'#899791');
    // The outer edge of each pleat is lit. Its depth shrinks as it closes.
    var top=21+lift;
    bar(10,top,34,61-top,ink);
    for(var i=0;i<4;i++){
      var y=top+Math.round((61-top)*i/4);
      var h=top+Math.round((61-top)*(i+1)/4)-y;
      for(var row=0;row<h;row++){
        var u=(row+0.5)/h, edge=3+Math.floor(6*Math.abs(2*u-1));
        bar(edge,y+row,54-2*edge,1,ink);
        if(!row)continue;
        bar(edge+2,y+row,50-2*edge,1,u<0.48?'#914028':'#492022');
        bar(edge+5,y+row,41-2*edge,1,u<0.48?'#ba6139':u<0.72?'#803925':'#5e2820');
        if(u<0.48)bar(edge+8,y+row,7,1,'#da8651');
      }
    }
    // A single bent handle on the moving wooden platen.
    for(var post=15;post<=33;post+=18){
      bar(post,lift+4,6,10,ink);bar(post+1,lift+6,3,7,'#596568');
    }
    bar(12,lift+1,30,7,ink);bar(13,lift+2,28,5,'#82402a');
    bar(14,lift+2,26,2,active?'#c3f4e5':'#efa35f');
    for(i=0;i<2;i++){
      y=i?60:lift+13;
      bar(1,y,52,10,ink);bar(2,y+1,50,7,'#6d3524');
      bar(2,y+1,50,4,'#a8522d');bar(3,y+1,48,1,active&&!i?'#bcf6ea':'#ed9954');
      for(var x=7;x<=41;x+=34){
        bar(x,y,6,9,ink);bar(x+1,y+1,4,7,'#47545b');bar(x+2,y+2,2,2,'#a5b0a2');
      }
    }
    bar(4,70,46,8,ink);bar(5,71,44,5,'#354047');bar(6,71,41,1,'#68797a');
  }

  function hearthTendForeground(c, L) {
    if (!bathMainRoomVisible()) return;
    var t = hearthTending(), d = hearthTendLayout(L).door, r = L.box;
    var s = Math.max(0.46, Math.min(1.3, r.drum.sy*0.6));
    var handle = !!(t.hand && t.hand.tool === 'door') || (hearthHand.visible && !bathToolTouchControls() &&
      hearthWheelAt(hearthHand,d));
    c.save(); c.lineJoin = 'round'; c.lineCap = 'round';
    hearthDrawDamper(c,r,d,t,handle);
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
