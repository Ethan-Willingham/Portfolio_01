  // One composition on every screen: copper bath over the joined furnace,
  // with all tool columns below the left landing. Only viewport size changes fit.
  function hearthRoomLayout() {
    var w = canvas.width / dpr, h = canvas.height / dpr;
    var compact = h < 500 || w < 700, gap = 8;
    var F = BATH_FLOORS[0], curve = bathTubCurve(F, F.tubs[0]);
    var shoulder = bathRimPoint(curve, curve.x0 + (curve.x1 - curve.x0) * 0.06, 24);
    var outerWorldW = curve.x0 + curve.x1 - 2 * shoulder.x;
    var cw = Math.max(96, Math.min(144, w * 0.18));
    var controls = { x: 8, y: 0, w: cw * 2 + gap, h: h };
    var bodyWidth = Math.max(88, w - controls.w - 48);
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
    var rowGap=Math.min(50,Math.max(33,Math.floor((h-151)/4)));
    var rowHeight=rowGap-6;
    var cy = Math.max(58, Math.min(h - (h<500?55:92) - rowGap*4, landingY + 18));
    var left = controls.x, right = left + cw + gap, half = (cw - gap) / 2;
    var bin = { x: left, y: cy, w: cw, h: rowHeight };
    var pump = { x: left, y: cy + rowGap, w: cw, h: rowHeight };
    var action = { x: right, y: cy, w: cw, h: rowHeight };
    var ash = { x: right, y: cy + rowGap, w: cw, h: rowHeight };
    var tools = [
      { x: left, y: cy + rowGap*2, w: half, h: rowHeight },
      { x: left + half + gap, y: cy + rowGap*2, w: half, h: rowHeight },
      { x: left, y: cy + rowGap*3, w: half, h: rowHeight },
      { x: left + half + gap, y: cy + rowGap*3, w: half, h: rowHeight }
    ];
    var water = { x: right, y: cy + rowGap*2, w: cw, h: rowHeight };
    var meter = { x: right, y: cy + rowGap*3, w: cw, h: rowHeight };
    if (bathMode && typeof hearthCasingProfile === 'function') hearthChamberSetLayout(box, true);
    return { w: w, h: h, top: 0, footer: h, station: station, scene: scene, box: box, controls: controls,
      bin: bin, pump: pump, action: action, ash: ash, tools: tools, water: water, meter: meter,
      bodyWidth: bodyWidth, outerWorldW: outerWorldW, shoulderDepth: shoulder.y - curve.y0,
      compact: compact, touch: !!isMobile, mobile: false, wide: true, side: false, landscape: false };
  }
  function hearthStationReadout(bed) {
    var weight = 0, fuel = 0, air = 0, burning = 0, ash = bed.ash ? bed.ash.length : 0;
    for (var i = 0; i < bed.chunks.length; i++) {
      var b = bed.chunks[i]; if (b.held) continue;
      if (b.ash) { ash++; continue; }
      if (hearthMaterial(b.material).role !== 'fuel' || !(b.fuel > 0)) continue;
      var share = b.fuelShare || 1;
      weight += share; fuel += b.fuel * share;
      if (b.lit) { burning += share; air += b.oxygen * share; }
    }
    if (!weight) return ash ? 'TURN GRATE TO CLEAR ASH' : 'DROP FUEL TO BEGIN';
    if (bed.ashLoad > 0.3) return 'TURN GRATE TO CLEAR ASH';
    if (!burning) return 'DRAG STRIKER OVER FUEL';
    if (air / burning < 0.4) return 'WORK BELLOWS FOR AIR';
    if (fuel / weight < 0.16) return 'EMBERS, ADD FUEL';
    return bed.thermalKW > 0.05 ? 'FIRE HEATING COPPER' : 'FIRE CATCHING';
  }
  function hearthDrawFuelControl(c, r, pump) {
    var bed = hearthBeds.boiler;
    hearthPlate(c, r, true);
    var ix = r.x + Math.min(26, r.w * 0.25), iy = r.y + r.h / 2;
    if (pump) {
      c.fillStyle = BLD.woodDark; c.fillRect(ix - 15, iy + 5, 30, 3);
      c.fillStyle = BLD.woodMid; c.fillRect(ix - 16, iy - 9 + bed.air * 4, 32, 3);
      c.fillStyle = BLD.woodBase; c.beginPath(); c.moveTo(ix - 13, iy - 6 + bed.air * 4);
      c.lineTo(ix + 12, iy - 6 + bed.air * 4); c.lineTo(ix + 16, iy); c.lineTo(ix + 12, iy + 5); c.closePath(); c.fill();
      if (r.w >= 110) hearthText(c, 'BELLOWS', r.x + r.w - 7, iy, 11, BLD.cream, 'right');
      else hearthText(c, 'AIR', r.x + r.w - 5, iy, 11, BLD.cream, 'right');
      hearthButtons.push(Object.assign({ action: 'pump' }, r)); return;
    }
    hearthDrawCoal(c, hearthHandPreview(), ix, iy - 2, 0.48, hearthToolTime);
    var def = hearthMaterial(hearthHand.material), unlimited = hearthDevSupplies();
    var count = unlimited ? (r.w >= 124 ? 'UNLIMITED' : 'FREE') : hearthMaterialCount(hearthHand.material);
    var label = r.w >= 124 ? (unlimited ? 'MATERIALS' : def.label.toUpperCase()) : 'FUEL';
    hearthText(c, label, r.x + r.w - 7, iy - 8, 11, BLD.cream, 'right');
    hearthText(c, count + '  >', r.x + r.w - 7, iy + 9, 11, BLD.goldPale, 'right');
    hearthButtons.push(Object.assign({ action: 'fuels' }, r));
  }
  function hearthDrawHeldFuel(c, L) {
    if (!hearthDrag) return;
    var d = hearthDrag;
    hearthDrawCoal(c, d.b, d.x, d.y, L.box.w / HEARTH_WIDTH, hearthToolTime);
    c.strokeStyle = BLD.goldPale; c.lineWidth = 1;
    hearthCasingPath(c, hearthCasingProfile(L.box, !L.landscape), false); c.stroke();
  }
  function hearthDrawStation(c) {
    var L = hearthRoomLayout(), r = L.station, box = L.box, bed = hearthBeds.boiler;
    c.save(); c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.fillStyle = BLD.woodDeep; c.fillRect(r.x, r.y, r.w, r.h);
    hearthDrawCasing(c, box, bed, bathBoilerHover, !L.landscape);
    hearthDrawFuelControl(c, L.bin, false);
    hearthDrawFuelControl(c, L.pump, true);
    hearthPlate(c, L.action, hearthHand.mode === 'striker');
    hearthDrawStriker(c, L.action.x + (L.action.w < 110 ? L.action.w / 2 : 26), L.action.y + 23, 0.7, hearthToolPulse);
    if (L.action.w >= 110) hearthText(c, 'STRIKER', L.action.x + L.action.w - 8, L.action.y + 23, 11, BLD.cream, 'right');
    hearthButtons.push(Object.assign({ action: 'strike' }, L.action));
    hearthDrawGrateControl(c, L.ash);
    if (L.wide || L.side) {
      hearthText(c, hearthStationReadout(bed), L.controls.x + L.controls.w / 2, L.h - 10, 10, BLD.cream, 'center');
    } else {
      // Keep the sloping ironwork continuous behind the compact readings.
      var readY = L.h >= 500 ? L.h - 12 : r.y + 8;
      hearthText(c, hearthStationReadout(bed), r.x + r.w / 2, readY, 11, BLD.cream, 'center');
    }
    hearthDrawHeldFuel(c, L);
    c.restore();
  }
