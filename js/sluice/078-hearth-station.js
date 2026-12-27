  // One composition on every screen: copper bath over the joined furnace,
  // with all tool columns below the left landing. Only viewport size changes fit.
  function hearthRoomLayout() {
    var w = canvas.width / dpr, h = canvas.height / dpr;
    var compact = h < 500 || w < 700, gap = 8;
    var F = BATH_FLOORS[0], curve = bathTubCurve(F, F.tubs[0]);
    var shoulder = bathRimPoint(curve, curve.x0 + (curve.x1 - curve.x0) * 0.06, 24);
    var outerWorldW = curve.x0 + curve.x1 - 2 * shoulder.x;
    var panelWidth = Math.max(192, Math.min(317, Math.round(w * 0.276)));
    var controls = { x: compact ? 10 : 22, y: 0, w: panelWidth, h: h };
    var bodyWidth = Math.max(88, w - controls.w - controls.x - 48);
    var scene = { x: 0, y: 0, w: w, h: Math.max(44, h - 26) };
    var floor = (curve.y0 + curve.D + 24 - cam.y) * worldScale;
    var station = { x: 0, y: floor, w: w, h: Math.max(0, h - floor) };
    // Draw and collide against the same continuous ellipse under the copper.
    var outerX = (shoulder.x - cam.x) * worldScale;
    var outerW = outerWorldW * worldScale;
    var outerY = (shoulder.y - cam.y) * worldScale;
    var outerH = Math.max(88, outerW / (HEARTH_PHI * HEARTH_PHI));
    var box = { x: outerX + outerW * HEARTH_BOWL_ENTRY, y: outerY + outerH * HEARTH_BOWL_CUT,
      w: outerW * HEARTH_BOWL_SPAN, h: outerH * (1 - HEARTH_BOWL_CUT),
      bowl: { x: outerX, y: outerY, w: outerW, h: outerH } };
    var landingY = (F.fr * TILE - cam.y) * worldScale;
    var footer = h < 500 ? 54 : 82;
    gap = compact ? 4 : 7;
    var rh = Math.max(44, Math.min(68, Math.floor((h - landingY - footer - 3 * gap - 42) / 4)));
    var total = 4 * rh + 3 * gap, space = h - footer - total - landingY;
    controls.h = total;
    controls.y = Math.round(Math.max(54, Math.min(h - footer - total - 7, landingY + Math.max(13, space * 0.42))));
    var main = Math.floor((panelWidth - gap) / 2);
    function slot(row, col) {
      return { x: controls.x + (col === 1 ? main + gap : 0), y: controls.y + row * (rh + gap),
        w: col == null ? panelWidth : main, h: rh };
    }
    var bin = slot(1), action = slot(2), fill = slot(0), pump = slot(3, 0);
    var tools = [slot(0, 0), slot(0, 1), slot(1, 0), slot(1, 1), slot(3, 1)];
    var water = slot(2, 0), ash = slot(2, 1);
    if (bathMode && typeof hearthCasingProfile === 'function') hearthChamberSetLayout(box, true);
    return { w: w, h: h, top: 0, footer: h, station: station, scene: scene, box: box, controls: controls,
      bin: bin, pump: pump, action: action, ash: ash, tools: tools, water: water, fill: fill,
      bodyWidth: bodyWidth, outerWorldW: outerWorldW, shoulderDepth: shoulder.y - curve.y0,
      compact: compact, touch: !!isMobile, mobile: false, wide: true, side: false, landscape: false };
  }
  function hearthDrawHeldFuel(c, L) {
    if (!hearthDrag) return;
    var d = hearthDrag;
    hearthDrawCoal(c, d.b, d.x, d.y, L.box.w / HEARTH_WIDTH, hearthToolTime);
    c.strokeStyle = BLD.goldPale; c.lineWidth = 1;
    hearthCasingPath(c, hearthCasingProfile(L.box, !L.landscape), false); c.stroke();
  }
  // Decide the next useful action once for both the lit control and the rail.
  function bathGuide() {
    var bed = hearthBeds.boiler, t = bathThermalTemperature(), mode = bathTool.mode;
    var fuel = 0, lit = 0, current = hearthHand.material, stock = hearthMaterialCount(current);
    for (var i = 0; i < bed.chunks.length; i++) {
      var b = bed.chunks[i];
      if (b.held || b.ash || !(b.fuel > 0) || hearthMaterial(b.material).role !== 'fuel') continue;
      fuel++; if (b.lit) lit++;
    }
    function next(action, text) { return { action: action, text: text, lit: lit, fuel: fuel }; }
    if (hearthHand.rack) return next('', 'Pick a fuel or a mineral tint.');
    if (hearthHand.silos) return next('', bathNoticeT ? bathNotice : 'Choose a liquid for the hose. Guests need fresh water.');
    if (bathNoticeT > 0) return next('', bathNotice);
    if (typeof bathSpecial !== 'undefined' && bathSpecial) {
      if (bathSpecial === 'poker') return next('', 'Drag through the coals to turn them. Tap Stow poker to put it away.');
      if (bathSpecial === 'brush') return next('', 'Scrub a warm, wet shell back and forth. Tap Brush again for bare hands.');
      return next('', 'Sweep through the water or nudge a toy. Tap Paddle again for bare hands.');
    }
    if (mode === 'hand') return next('', 'Release to throw. A guest only soaks while floating free.');
    if (mode === 'claw') return next('', bathTool.held ? 'Move over the water and tap to release.' : 'Tap a guest to grab them. Tap Claw again to put it away.');
    if (mode === 'hose') {
      var name = liquidCatalog[bathSilos.selected].name;
      if (!hearthDevSupplies() && !bathLiquidCount(bathSilos.selected)) return next('liquids', 'Out of ' + name.toLowerCase() + '. Choose another tank or scoop more outside.');
      return next('', name + ' hose. Hold over the tub to pour. Tap Hose again to put it away.');
    }
    if (hearthHand.mode === 'fuel') return next('', 'Tap the firebox to place a piece. Choose Tongs in Tools to move it.');
    if (hearthHand.mode === 'striker') return next('', 'Swipe just above the fuel to cast sparks.');
    if (hearthHand.tools) return bed.ashLoad > 0.3 ? next('ash', 'Rake the ash to let air through the grate.') :
      next('', 'Use the hose to pour by hand or the claw to lift a guest.');
    if (bathTap.left) return next('', 'The tap stops on its own. Tap again to stop early.');
    var cooling = bathGuests.find(function (g) { return g.loft && !g.paid && !g.revisit && !bathLoftReady(g); });
    if (cooling && bathCanServe()) return next('', 'Drag ' + p3Name(cooling.s.id) + ' back to the warm tub to keep soaking.');
    if (bathGuests.some(function (g) { return g.revisit && !g.paid; }) &&
        !bathGuests.some(function (g) { return !g.revisit && !g.paid; }))
      return next('', 'Toss a friend onto the springboard. Send them home in Guests.');
    if (bathWater < BATH_MIN_WATER) {
      if (bathTap.settle) return next('', 'Filling the copper tub.');
      if (bathWaterCount() + bathWater < BATH_MIN_WATER) return next('', 'Get water in Build → Stock or scoop from the spring with F.');
      return next('fill', bathWaterCount() + bathWater < BATH_FILL ?
        'Fill the tub with the water in reserve.' : 'Fill the tub. The brass tap stops at 70 L.');
    }
    if (t > 48) return next('vent', typeof p3 !== 'undefined' && p3 && p3.vent ?
      'Cooling to 38°C. Soaks resume at 48°C.' : 'Too hot for guests. Open the vent or mix in cold water.');
    if (bathCanServe()) {
      if (bathGuests.some(function (g) { return !g.paid; })) {
        if (bathGuests.some(function (g) { return !g.paid && !g.revisit && !g.loft && g.st !== 'soak'; }))
          return next('', 'Guests jump in on their own. You can also pick them up and toss them.');
        if (typeof bathHouse !== 'undefined' && bathHouse && bathGuests.some(function(g){
          return !g.paid && !g.revisit && !g.loft && g.soak > 1 && g.soak < 9;
        })) return next('', 'Try Brush. Scrub the wet crust to help it break away.');
        return next('', bathThermal.damper > 0 ? 'The damper is venting heat to keep the bath comfortable.' :
          'Drag the water to make waves. Guests keep soaking while you mine.');
      }
      return next('bell', 'Bath ready. Guests hop in on their own.');
    }
    if (bed.ashLoad > 0.3 || (bed.chunks.length >= HEARTH_CAP && !fuel)) return next('ash', 'Open Tools and rake the ash to let air through the grate.');
    if (!fuel) {
      if (hearthMaterial(current).role !== 'fuel' || !stock) {
        var available = HEARTH_MATERIAL_ORDER.some(function (id) { return hearthMaterial(id).role === 'fuel' && hearthMaterialCount(id); });
        return available ? next('fuels', 'Choose a fuel from the rack to heat the bath.') : next('', 'Get coal in Build → Stock or mine some in the valley.');
      }
      return next('drop', 'Add one piece of ' + hearthMaterial(current).label.toLowerCase() + ' or drag it into the firebox.');
    }
    if (!lit) {
      if (!hearthHasTool('flint')) return next('', 'Mine stone for flint. The steel striker is here.');
      return hearthHand.sparks.length ? next('', 'Watch the sparks land.') : next('light', 'Light the fire or drag the striker across the fuel.');
    }
    if (bathGuests.some(function (g) { return !g.paid && g.st === 'soak'; }))
      return next('pump', 'Soaking starts at 30°C. The bellows speed up heating.');
    var waiting = bathGuests.find(function (g) { return !g.paid && g.st === 'wait'; });
    if (waiting) return next(bed.air < 0.3 ? 'pump' : '', 'Drag ' + p3Name(waiting.s.id) + ' into the water or wait for a jump at 30°C.');
    if (t < 30 && bed.air < 0.3) return next('pump', 'Pump the bellows for more heat. Guests jump in at 30°C.');
    return next('', 'The fire is heating the copper. Guests jump in at 30°C.');
  }

  function bathControl(c, r, action, title, detail, active, icon) {
    var h = hearthHand, down = hearthPress && hearthPress.action === action;
    var hover = h.visible && !bathToolTouchControls() && hearthContains(r, h.x, h.y);
    var fill = c.createLinearGradient(0, r.y, 0, r.y + r.h);
    fill.addColorStop(0, active ? '#ffdfa0' : hover ? '#4b6262' : icon ? '#39494b' : '#303e41');
    fill.addColorStop(1, active ? '#dca44d' : hover ? '#26393c' : '#192529');
    var pressed = down ? 2 : 0;
    c.save(); c.translate(0, pressed);
    function plate(x, y, w, height, color) {
      c.fillStyle = color; hearthChamfer(c, x, y, w, height, 4); c.fill();
    }
    plate(r.x - 1, r.y - 1, r.w + 2, r.h + 3, '#100f12');
    plate(r.x, r.y, r.w, r.h - 1, active ? '#fff1be' : hover ? '#b6c4b2' : '#617071');
    plate(r.x + 1, r.y + 1, r.w - 2, r.h - 3, fill);
    var wide = r.w >= 150, x = r.x + (wide ? 51 : 35), y = r.y + r.h * 0.5;
    var ink = active ? '#302215' : '#f5edd4';
    if (icon) {
      var ix = r.x + (wide ? 26 : 18);
      c.save(); c.translate(ix, y); c.scale(wide ? 1 : 0.77, wide ? 1 : 0.77);
      if (icon === 'water') {
        c.beginPath(); c.moveTo(0, -16); c.bezierCurveTo(-3, -8, -12, -3, -11, 5);
        c.bezierCurveTo(-10, 18, 10, 18, 11, 5); c.quadraticCurveTo(12, 0, 0, -16);
        c.fillStyle = '#6ec5d3'; c.fill(); c.strokeStyle = '#17353b'; c.lineWidth = 2.4; c.stroke();
        c.strokeStyle = '#d6ffff'; c.lineWidth = 2; c.beginPath(); c.arc(0, 4, 6.5, 1.9, 3.5); c.stroke();
      } else if (icon === 'coal') {
        var piece = hearthHandPreview();
        hearthDrawCoal(c, piece, 0, 0, Math.min(0.66, 16 / piece.r), hearthToolTime);
      } else if (icon === 'air') {
        var air = Math.max(0, hearthBeds.boiler.air, typeof hearthTendSqueeze === 'function' ? hearthTendSqueeze() : 0);
        c.rotate(-0.18);
        c.fillStyle = '#4a261e'; c.fillRect(-15, -7 + 6*air, 29, 15 - 6*air);
        c.strokeStyle = '#150f12'; c.lineWidth = 3;
        for (var k = 0; k < 2; k++) {
          var lift = k ? 7 : -11 + 7 * air;
          c.fillStyle = '#b66a37'; c.fillRect(-18, lift, 33, 5);
          c.strokeRect(-18, lift, 33, 5);
          c.fillStyle = '#ffc880'; c.fillRect(-16, lift+1, 29, 1);
        }
        c.fillStyle = '#9cb9bb'; c.fillRect(14, 0, 6, 5);
        c.fillStyle = '#d9794c'; c.fillRect(-13, 2, 21, 2);
      } else hearthDrawStriker(c, -2, 0, 0.74, hearthToolPulse);
      c.restore();
      var key = { fill:'W', drop:'C', light:'F', pump:'B' }[action];
      var keyW = key && r.w >= 230 ? 42 : 0;
      if (keyW) {
        var keyX = r.x + r.w - 28;
        c.strokeStyle = active ? '#af7d3e' : '#72847e'; c.lineWidth = 1;
        c.strokeRect(keyX-11.5, y-11.5, 23, 23);
        hearthText(c, key, keyX, y, 13, active ? '#503416' : '#c1d3ce', 'center');
      }
      var size = r.w >= 245 ? 17 : 14;
      c.font = 'bold ' + size + 'px ' + UI_FONT;
      c.fillStyle = ink; c.textBaseline = 'middle'; c.textAlign = 'left';
      c.fillText(title, x, y - 8, r.x + r.w - x - keyW - 5);
      c.fillStyle = active ? '#614321' : '#b2cbc5';
      c.font = (wide ? 12 : 10) + 'px ' + UI_FONT; c.fillText(detail, x, y + 10, r.x + r.w - x - keyW - 4);
    } else {
      var size = r.w > 98 ? 13 : 11;
      c.font = 'bold ' + size + 'px ' + UI_FONT;
      c.fillStyle = ink; c.textBaseline = 'middle'; c.textAlign = 'center';
      c.fillText(title, r.x + r.w/2, y, r.w - 7);
    }
    if (action === 'pump' && hearthBeds.boiler.air > 0.03) {
      c.fillStyle = active ? '#594022' : '#efaf52';
      c.fillRect(r.x + 6, r.y + r.h - 7, (r.w - 12) * hearthBeds.boiler.air, 3);
    }
    c.restore();
    hearthButtons.push(Object.assign({ action: action }, r));
  }

  function hearthDrawStation(c) {
    var L = hearthRoomLayout(), r = L.station, box = L.box, bed = hearthBeds.boiler;
    c.save(); c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.fillStyle = BLD.woodDeep; c.fillRect(r.x, r.y, r.w, r.h);
    hearthDrawCasing(c, box, bed, bathBoilerHover, !L.landscape);
    if (typeof hearthTendDraw === 'function') hearthTendDraw(c, L);
    var rack = L.controls, guide = bathGuide(), a = guide.action;
    var padding = L.compact ? 5 : 11;
    bathInteriorTimber(c, rack.x - padding, rack.y - padding, rack.w + padding * 2, rack.h + padding * 2);
    c.fillStyle = '#201916'; c.fillRect(rack.x - padding + 3, rack.y - padding + 3, rack.w + 2 * padding - 6, rack.h + 2 * padding - 6);
    if (!L.compact) for (var post = 0; post < 2; post++) {
      for (var stud = 0; stud < 3; stud++)
        hearthIronBolt(c, rack.x + post * (rack.w + 12) - 6, rack.y + 4 + stud * (rack.h - 8) / 2, 2.2);
    }
    var name = hearthMaterial(hearthHand.material).label.toLowerCase(), dev = hearthDevSupplies();
    var remaining = dev ? 'Unlimited' : Math.floor(bathWaterCount()/100) + ' L in reserve';
    var stock = dev ? 'Unlimited' : hearthMaterialCount(hearthHand.material) + ' in stock';
    var adding = bathWater >= BATH_FILL - 100;
    var hose = bathTool.mode === 'hose', claw = bathTool.mode === 'claw';
    if (hearthHand.tools || hose || claw) {
      bathControl(c, L.tools[0], 'hose', hose ? 'Stow hose' : 'Hose', hose);
      bathControl(c, L.tools[1], 'tool-spray', bathTool.shower ? 'Use jet' : 'Shower', hose && bathTool.shower);
      bathControl(c, L.tools[2], 'claw', claw ? 'Stow claw' : 'Claw', claw);
      if (claw) bathControl(c, L.tools[3], 'tool-grip', bathTool.held ? 'Drop guest' : 'Grab guest', !!bathTool.held);
      else bathControl(c, L.tools[3], 'hand', 'Tongs', false);
      bathControl(c, L.water, 'liquids', 'Tanks', a === 'liquids');
      bathControl(c, L.ash, 'ash', hearthHand.rake ? 'Raking' : 'Rake ash', a === 'ash');
      bathControl(c, L.pump, 'poker', 'Fire poker', false);
      bathControl(c, L.tools[4], 'tools', 'Back', true);
    } else {
      bathControl(c, L.fill, 'fill', bathTap.left ? 'Stop tap' : bathTap.settle ? 'Filling…' : adding ? 'Add water' : 'Fill tub', remaining, a === 'fill' || !!bathTap.left, 'water');
      bathControl(c, L.bin, 'drop', 'Add ' + name, stock, a === 'drop' || hearthHand.mode === 'fuel', 'coal');
      if (guide.lit && guide.fuel === guide.lit && hearthHand.mode !== 'striker') {
        bathControl(c, L.action, 'pump', 'Pump bellows', bed.air > 0.3 ? 'Air flowing' : 'Fire lit', a === 'pump', 'air');
      } else {
        bathControl(c, L.action, 'light', 'Light fire', 'Flint & steel', a === 'light' || hearthHand.mode === 'striker', 'flint');
      }
      bathControl(c, L.pump, 'fuels', 'Fuel rack', a === 'fuels');
      var poker = typeof bathSpecial !== 'undefined' && bathSpecial === 'poker';
      bathControl(c, L.tools[4], poker ? 'poker' : 'tools', poker ? 'Stow poker' : 'Tools', a === 'ash' || poker);
    }
    if (bathMainRoomVisible()) {
      var pt = bathTapPoint(), radius = Math.max(22, 23 * worldScale);
      hearthButtons.push({action: 'fill', x: (pt.x - cam.x) * worldScale - radius,
        y: (pt.y - 20 - cam.y) * worldScale - radius, w: radius * 2, h: radius * 2});
    }
    hearthDrawHeldFuel(c, L);
    c.restore();
  }
