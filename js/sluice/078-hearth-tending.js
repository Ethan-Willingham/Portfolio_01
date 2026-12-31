  /* ---- Rotary draft vent, leather bellows and poker. All use the existing boiler. ---- */
  // Tending input is transient. A new bed starts with an open vent and
  // no attached hand. Momentum, air, ash and burning fuel use the bed save.
  var HEARTH_OPEN_ANGLE = 1.48, HEARTH_BELLOWS_TRAVEL = 27;
  function hearthTending() {
    var bed = hearthBeds.boiler;
    if (!bed.tending) bed.tending = {
      hand: null, angle: HEARTH_OPEN_ANGLE, spin: 0, raised: true,
      fold: 0, rebound: 0, air: bed.air, airTravel: 0, setting: HEARTH_OPEN_ANGLE, embers: 0, tip: null, hot: 0, sound: 0
    };
    return bed.tending;
  }
  function hearthTendBusy() { return !!hearthTending().hand; }
  function hearthTendSqueeze() { return hearthTending().fold; }
  function hearthDraftFraction(angle) {
    return (1-Math.cos(angle))/(1-Math.cos(HEARTH_OPEN_ANGLE));
  }
  function hearthTendLayout(L) {
    var drum=L.box.drum, sx=drum.sx, sy=drum.sy;
    var bx=drum.x+69*sx, bw=Math.max(44,68*sx), bh=Math.max(44,60*sy);
    var x=drum.x+132*sx, y=drum.y+159*sy;
    var w=Math.max(44,50*sx), h=Math.max(44,42*sy);
    // On a phone let the hit area grow down into the plinth, not up
    // into the fuel. A tap on a coal must still pick up that coal.
    var top=Math.min(L.controls.y-h-1,Math.max(y-h/2,L.box.bowl.y+L.box.bowl.h));
    var left=Math.max(44,x-w/2);
    if(bx>left)bx=left;
    return {
      bellows: {x:Math.max(0,bx-bw),y:Math.min(L.controls.y-bh-2,drum.y+152*sy-bh/2),w:bw,h:bh},
      door: {x:x,y:y,sx:sx,sy:sy,span:Math.max(18,26*sy),
        bowl:L.box.bowl, hit:{x:left,y:top,w:w,h:h}}
    };
  }
  function hearthVentAt(p,d) {
    return hearthContains(d.hit,p.x,p.y) && !hearthContains(d.bowl,p.x,p.y);
  }
  function hearthTendAt(p) {
    var layout = hearthTendLayout(hearthRoomLayout()), d = layout.door;
    // The larger fire opening has priority over both expanded touch targets.
    if (hearthContains(d.bowl,p.x,p.y)) return '';
    if (hearthVentAt(p,d)) return 'door';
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
      angle: t.angle, aim: t.angle, span: layout.door.span, wheel: layout.door,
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
    } else if (h.tool === 'door') {
      if (!h.moved && Math.hypot(p.x-h.x,dy)<=4) return true;
      h.moved=true;
      var d=h.wheel, dx0=(h.x-d.x)/d.sx, dy0=(h.y-d.y)/d.sy;
      var dx1=(p.x-d.x)/d.sx, dy1=(p.y-d.y)/d.sy;
      // Drag the rim clockwise to close. A press near the centre also
      // accepts a straight vertical stroke on a small touch screen.
      var turn=dy/h.span;
      if(Math.hypot(dx0,dy0)>7 && Math.hypot(dx1,dy1)>4){
        turn=Math.atan2(dx0*dy1-dy0*dx1,dx0*dx1+dy0*dy1)/(Math.PI/3);
      }
      var opening=Math.max(0,Math.min(1,hearthDraftFraction(h.angle)-turn));
      h.aim=Math.acos(1-opening*(1-Math.cos(HEARTH_OPEN_ANGLE)));
    } else if (Math.abs(dy) > 4 || h.moved) {
      h.moved = true;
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
            sfxPlay('hearth-bellows', { gain: .14 + .34 * fold, rate: 1.19 - .27 * fold, pan: -.36 });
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
    return true;
  }
  function hearthTendUp(p, id) {
    var t = hearthTending(), h = t.hand;
    if (!h || h.id !== id) return false;
    if (!bathMode || gamePaused || bathFading) return hearthTendCancel();
    hearthTendMove(p, id);
    if (h.tool === 'door') {
      t.setting = h.moved ? h.aim : t.raised ? 0 : HEARTH_OPEN_ANGLE;
      t.raised = t.setting > 1.01;
      if (!h.moved) t.spin = t.raised ? 3 : -1;
      if (typeof bathSetNotice === 'function') {
        var fraction = hearthDraftFraction(t.setting);
        bathSetNotice(fraction>.98 ? 'Vent open. More air reaches the fire.' :
          fraction<.02 ? 'Vent closed. The fire burns more slowly.' :
          'Vent '+Math.round(100*fraction)+'% open. Turn it to adjust the fire.');
        bathNoticeT = 2;
      }
    } else if (h.tool === 'bellows') {
      if (!h.moved) {
        hearthPump('boiler'); t.air = hearthBeds.boiler.air;
        t.fold = 0.86; t.rebound = 0;
        sfxPlay('hearth-bellows', { gain: .44, rate: .94, pan: -.36 });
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
        sfxPlay('hearth-coal', { gain: Math.min(.35, .12 + closing / 1350), rate: 1.22, pan: -.28 }); t.sound = 0.12;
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
      // Ease the cast shutter onto its stop or the setting left by the hand.
      if (holding || t.setting > 0) {
        var aim = holding ? h.aim : t.setting;
        t.spin += ((aim - t.angle) * (holding ? 510 : 144) - t.spin * (holding ? 32 : 15)) * step;
      } else t.spin -= (23 * Math.sin(t.angle) + 3.6 * t.spin) * step;
      t.angle += t.spin * step;
      if (t.angle <= 0 || t.angle >= HEARTH_OPEN_ANGLE) {
        if (Math.abs(t.spin) > 0.85 && bathMode && t.sound <= 0) {
          sfxPlay('metal-latch', { gain: Math.min(.38, Math.abs(t.spin) * .07), rate: .77, pan: -.33 });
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
    // The auxiliary draft can close while the coals retain natural air.
    var open = hearthDraftFraction(t.angle);
    if (bed.air>.005) t.airTravel=(t.airTravel+dt*(52+145*bed.air)*(.48+.52*open))%1200;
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
    c.translate(3, 122);
    hearthDrawBellows(c, t.fold, hover || hot);
    c.restore();
  }

  // The pump pivots at the nozzle. The four leather pleats collapse
  // between the fixed lower board and the long hinged handle.
  function hearthDrawBellows(c, fold, active) {
    var ink='#130f17', lift=HEARTH_BELLOWS_TRAVEL*Math.max(0,Math.min(1,fold));
    var angle=Math.asin((35-lift)/58);
    function bar(x,y,w,h,color) {
      c.fillStyle=color;c.fillRect(x,y,w,h);
    }
    function board() {
      bar(-60,-4,65,9,ink);bar(-59,-3,63,7,'#633122');
      bar(-59,-3,62,4,'#a35932');bar(-58,-3,60,1,active?'#b3f2e7':'#ad7e51');
      for(var i=-45;i<=-11;i+=34){
        bar(i,-4,5,9,ink);bar(i+1,-3,3,7,'#465157');bar(i+1,-2,3,2,'#98a49d');
      }
    }
    // A fixed pipe under the coals, with an iron collar at the air inlet.
    bar(58,41,25,12,ink);bar(60,42,22,9,'#55413a');
    bar(60,43,22,5,'#372925');bar(60,42,21,1,'#97715a');
    bar(73,39,6,16,ink);bar(74,40,4,13,'#465056');bar(74,42,4,3,'#9da49c');
    c.save();c.translate(60,47);
    var endX=-44*Math.cos(angle), endY=-44*Math.sin(angle);
    for(var i=0;i<4;i++){
      var t=i/4, next=(i+1)/4;
      var x0=-44+(endX+44)*t, y0=8+(endY-10)*t;
      var x1=-44+(endX+44)*next, y1=8+(endY-10)*next;
      var lipX=(x0+x1)/2-4, lipY=(y0+y1)/2;
      c.beginPath();c.moveTo(-3,6-t*9);c.lineTo(x0,y0);c.lineTo(lipX,lipY);
      c.lineTo(x1,y1);c.lineTo(-3,6-next*9);c.closePath();
      c.fillStyle='#502122';c.fill();c.strokeStyle=ink;c.lineWidth=1.5;c.stroke();
      c.beginPath();c.moveTo(lipX,lipY);c.lineTo(x1,y1);c.lineTo(-5,6-next*9);
      c.fillStyle='#7c4231';c.fill();
      c.beginPath();c.moveTo(lipX,lipY);c.lineTo(-11,5-next*11);
      c.lineWidth=1;c.strokeStyle='#b16943';c.stroke();
    }
    c.save();c.translate(0,8);board();c.restore();
    c.rotate(angle);c.translate(0,-4);board();
    bar(-63,-5,17,10,ink);bar(-62,-4,15,8,'#85482b');
    bar(-62,-4,15,5,'#bd733f');bar(-61,-3,13,2,active?'#b3f2e7':'#c39669');
    c.restore();
    hearthIronBolt(c,60,47,6);
  }

  function hearthTendForeground(c, L) {
    if (!bathMainRoomVisible()) return;
    var t = hearthTending(), d = hearthTendLayout(L).door, r = L.box;
    var s = Math.max(0.46, Math.min(1.3, r.drum.sy*0.6));
    var handle = !!(t.hand && t.hand.tool === 'door') || (hearthHand.visible && !bathToolTouchControls() &&
      hearthVentAt(hearthHand,d));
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
