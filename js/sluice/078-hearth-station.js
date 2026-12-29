  // One composition on every screen: copper bath over the joined furnace,
  // with all tool columns below the left landing. Only viewport size changes fit.
  function hearthRoomLayout() {
    var w = canvas.width / dpr, h = canvas.height / dpr;
    var compact = h < 500 || w < 700, gap = 8;
    var F = BATH_FLOORS[0], curve = bathTubCurve(F, F.tubs[0]);
    var shoulder = bathRimPoint(curve, curve.x0 + (curve.x1 - curve.x0) * 0.06, 24);
    var outerWorldW = curve.x0 + curve.x1 - 2 * shoulder.x;
    var short = h < 365;
    var panelWidth = Math.max(short ? 208 : 192, Math.min(317, Math.round(w * 0.276)));
    var controls = { x: compact ? 10 : 22, y: 0, w: panelWidth, h: h };
    var bodyWidth = Math.max(88, w - controls.w - controls.x - 48);
    var scene = { x: 0, y: 0, w: w, h: Math.max(44, h - 26) };
    var floor = (curve.y0 + curve.D + 24 - cam.y) * worldScale;
    var station = { x: 0, y: floor, w: w, h: Math.max(0, h - floor) };
    // Draw and collide against the same continuous ellipse under the copper.
    var outerX = (shoulder.x - cam.x) * worldScale;
    var outerW = outerWorldW * worldScale;
    var outerY = (shoulder.y - cam.y) * worldScale;
    var outerH = Math.max(h < 285 ? 38 : 88, outerW / (HEARTH_PHI * HEARTH_PHI));
    var box = { x: outerX + outerW * HEARTH_BOWL_ENTRY, y: outerY + outerH * HEARTH_BOWL_CUT,
      w: outerW * HEARTH_BOWL_SPAN, h: outerH * (1 - HEARTH_BOWL_CUT),
      bowl: { x: outerX, y: outerY, w: outerW, h: outerH } };
    var landingY = (F.fr * TILE - cam.y) * worldScale;
    var footer = h < 249 ? 0 : h < 500 ? 54 : 82;
    gap = compact ? 4 : 7;
    var rows = short ? 3 : 4;
    var rh = Math.max(44, Math.min(68, Math.floor((h - landingY - footer - (rows - 1) * gap - (short ? 15 : 42)) / rows)));
    var total = rows * rh + (rows - 1) * gap, space = h - footer - total - landingY;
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
    if (short) {
      // Keep 44 px controls AND a dry landing high enough to pick up a guest.
      // Eight tools occupy a separate three-column face on this same footprint.
      fill = slot(0,0); bin = slot(0,1); action = slot(1); pump = slot(2,0);
      tools[4] = slot(2,1);
      if (hearthHand.tools || bathTool.mode === 'hose' || bathTool.mode === 'claw') {
        var third = Math.floor((panelWidth - gap * 2) / 3);
        function smallCell(i) {
          return { x:controls.x + i%3*(third+gap), y:controls.y + Math.floor(i/3)*(rh+gap), w:third, h:rh };
        }
        tools = [smallCell(0),smallCell(1),smallCell(3),smallCell(4),smallCell(7)];
        tools[4].w = panelWidth - third - gap;
        water = smallCell(2); ash = smallCell(5); pump = smallCell(6);
      }
    }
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
    if (hearthHand.rack) return next('', bathNoticeT ? bathNotice : 'Pick a fuel or a mineral tint.');
    if (hearthHand.silos) return next('', bathNoticeT ? bathNotice : 'Choose a liquid for the hose. Guests need fresh water.');
    if (bathNoticeT > 0) return next('', bathNotice);
    if (typeof bathSpecial !== 'undefined' && bathSpecial) {
      if (bathSpecial === 'poker') return next('', 'Drag through the coals to turn them. Tap Stow poker to put it away.');
      if (bathSpecial === 'brush') return next('', 'Scrub a warm, wet shell back and forth. Tap Brush again for bare hands.');
      return next('', 'Sweep through the water or nudge a toy. Tap Paddle again for bare hands.');
    }
    if (mode === 'hand') return next('', 'Release to throw. A guest only soaks while floating free.');
    if (mode === 'claw') {
      if (bathTool.grab) return next('', 'Reaching for a guest…');
      if (bathTool.place) return next('', 'Lowering the claw…');
      return next('', bathTool.held ? 'Tap the water to lower and release ' + p3Name(bathTool.held.s.id) + '.' :
        bathGuests.length ? 'Tap a guest to lift them, then tap where they should land.' : 'The claw lifts guests. Invite a visitor first.');
    }
    if (mode === 'hose') {
      var name = liquidCatalog[bathSilos.selected].name;
      if (!hearthDevSupplies() && !bathLiquidCount(bathSilos.selected)) return next('liquids', 'Out of ' + name.toLowerCase() + '. Choose another tank or scoop more outside.');
      return next('', name + (bathTool.shower ? ' shower' : ' jet') +
        (bathTool.valve ? ' is running. Stow the hose to stop.' : '. Hold over the tub to pour. Choose Tanks to switch liquids.'));
    }
    if (hearthHand.mode === 'fuel') return fuel && !lit ?
      next('light', 'Light the fire or tap the firebox to add more.') :
      next('', 'Tap the firebox to place a piece. Use Tongs in Tools to move it.');
    if (hearthHand.mode === 'striker') return next('', 'Swipe just above the fuel to cast sparks.');
    if (hearthHand.tools) return bed.ashLoad > 0.3 ? next('ash', 'Rake the ash to let air through the grate.') :
      next('', 'Use the hose to pour by hand or the claw to lift a guest.');
    if (bathTap.left) return next('', 'The tap stops on its own. Tap again to stop early.');
    var cooling = bathGuests.find(function (g) { return g.loft && !g.paid && !g.revisit && !bathLoftReady(g); });
    if (cooling && bathCanServe()) return next('', 'Drag ' + p3Name(cooling.s.id) + ' back to the warm tub to keep soaking.');
    if (bathGuests.some(function (g) { return g.revisit && !g.paid; }) &&
        !bathGuests.some(function (g) { return !g.revisit && !g.paid; }))
      return next('', bathFixture('board').on ? 'Toss a friend onto the springboard. Send them home in Guests.' :
        'Drag and release to toss a friend. Send them home in Guests.');
    if (bathWater < BATH_MIN_WATER) {
      if (bathTap.settle) return next('', 'Filling the copper tub.');
      if (bathWaterCount() + bathWater < BATH_MIN_WATER) return next('', 'Get water in Build → Stock or use Scoop at the spring.');
      return next('fill', bathWaterCount() + bathWater < BATH_FILL ?
        'Fill the tub with the water in reserve.' : 'Open the tap to fill the tub. It stops at 70 L.');
    }
    if (t > 48) return next('vent', typeof p3 !== 'undefined' && p3 && p3.vent ?
      'Cooling to 38°C. Soaks resume at 48°C.' : 'Too hot for guests. Open the vent or mix in cold water.');
    if (bathCanServe()) {
      if (bathGuests.some(function (g) { return !g.paid; })) {
        var dry=bathGuests.find(function(g){return !g.paid && !g.revisit && !g.loft && g.st!=='soak';});
        if(dry && dry.s._playSupport && dry.s._playSupport.key==='raft')
          return next('', 'Lift '+p3Name(dry.s.id)+' off the raft and into the bath to keep soaking.');
        if(dry && dry.manual && dry.soak>0 && Math.abs(dry.s.vy)<48)
          return next('', 'Slide '+p3Name(dry.s.id)+' into the water to finish the soak.');
        if(dry) return next('', 'Guests jump in on their own. You can also pick them up and toss them.');
        if (typeof bathHouse !== 'undefined' && bathHouse && bathGuests.some(function(g){
          return !g.paid && !g.revisit && !g.loft && g.soak > 1 && g.soak < 9;
        })) return next('', 'Try Brush. Scrub the wet crust to help it break away.');
        if (typeof bathHouse !== 'undefined' && bathHouse && !bathHouse.stars && bathFixture('board').on && bathGuests.some(function(g){
          return !g.paid && !g.revisit && g.soak >= 9;
        })) return next('', 'Try dropping a guest on the striped board. See more tricks in Guests.');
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

  // Painted pictograms share one 24-unit grid. The well around the four
  // moving parts keeps dark coal readable even against a dark faceplate.
  var bathDies = {
    hose: ['M3 19h6a3 3 0 0 0 0-6H7a4 4 0 0 1 0-8h3l3 3-3 3-3-3', 'M14 7l7-4m-5 6h6m-7 2 6 4'],
    'tool-spray': ['M3 20V6a4 4 0 0 1 8 0M6 11q0-5 6-5t6 5z', 'M8 14l-2 5m6-5v7m4-7 2 5'],
    claw: ['M12 2v5M9 7h6v4H9zM9 10l-6 5 4 6 2-2-2-3 4-4m4-2 6 5-4 6-2-2 2-3-4-4'],
    'tool-grip': ['M3 5v11l5 5m13-16v11l-5 5','M17 11a5 5 0 1 1-10 0 5 5 0 1 1 10 0'],
    hand: ['M4 3l15 14-2 4M20 3 5 17l2 4', 'M10 11h4'],
    liquids: ['M3 4h7v16H3zM14 4h7v16h-7z','M5 10h3m8 5h3M5 13h3m-3 3h3'],
    ash: ['M14 11l7-8M4 7l13 13M7 10l-5 5m8-2-5 5m8-2-5 5'],
    poker: ['M3 20l12-12 2 2-12 12zM14 7l4-4a2 2 0 1 1 3 3l-4 4','M4 18l5 1'],
    fuels: ['M2 12l3 9h14l3-9zM7 15l1 3m4-3v3m5-3-1 3','M4 10l3-5 4 2 3-4 5 2 1 5'],
    tools: ['M3 9h18v11H3zM8 8V5h8v3M3 13h18','M10 12h4v4h-4z'],
    back: ['M10 6l-7 6 7 6M4 12h11q5 0 5 6'],
    exit: ['M12 4h8v16h-8M8 7l-6 5 6 5M3 12h11'],
    'close-tray':['M6 6l12 12M18 6 6 18']
  };
  var bathDieCache = {};
  function bathEngrave(c, id, x, y, side, color, detail) {
    if (!bathDies[id] || typeof Path2D === 'undefined') return;
    var paths = bathDieCache[id] || (bathDieCache[id] = bathDies[id].map(function (d) { return new Path2D(d); }));
    c.save(); c.translate(x - side/2, y - side/2); c.scale(side/24, side/24);
    c.lineWidth = 2; c.lineJoin = c.lineCap = 'round';
    c.strokeStyle = color; c.stroke(paths[0]);
    if (paths[1]) { c.strokeStyle = detail; c.stroke(paths[1]); }
    c.restore();
  }
  var bathFace = 'Trebuchet MS, Verdana, sans-serif';
  function bathControl(c, r, action, title, detail, active, icon) {
    if (typeof detail === 'boolean') { active = detail; detail = ''; }
    var h = hearthHand, down = hearthPress && hearthPress.action === action;
    var hover = h.visible && !bathToolTouchControls() && hearthContains(r, h.x, h.y);
    var on = active && !icon && (action === 'claw' || action === 'hose' || action === 'tool-spray' || action === 'poker');
    var gold = active && !on;
    var pressed = down ? 2 : 0, y = r.y + r.h * 0.5 - 1;
    c.save();
    function plate(pad, offset, color) {
      c.fillStyle = color;
      hearthChamfer(c, r.x+pad, r.y+pad+offset, r.w-2*pad, r.h-2*pad-2, Math.max(2,7-pad)); c.fill();
    }
    function enamel(colors) {
      var g = c.createLinearGradient(0,r.y,0,r.y+r.h);
      colors.forEach(function (v,i) { g.addColorStop(i/(colors.length-1),v); });
      return g;
    }
    plate(-1, 2, '#100f17');
    plate(0, 2, active ? '#77431e' : '#45291e');
    c.translate(0,pressed);
    plate(0, 0, enamel(active ? ['#fff6bd','#e59243','#ffe4a4'] : hover ?
      ['#fff1bf','#d69757','#ffdda3'] : ['#e2b16a','#825136','#b58251']));
    plate(1.5, 0, gold ? '#a55c2d' : '#101e26');
    plate(2.5, 0, enamel(gold ? ['#ffe9a5','#f5bc5d','#df8b39'] :
      on ? ['#64caba','#2e827f','#135056'] : down ? ['#102427','#1e4146'] :
      hover ? ['#51747a','#31585d','#1f3943'] : ['#39545a','#243e46','#162c37']));
    c.fillStyle = gold ? '#fff4b2' : '#a4e4da42';
    c.fillRect(r.x+8,r.y+3,r.w-16,1);
    var ink = gold ? '#402316' : '#fff4d8', small = r.h < 52;
    c.textBaseline = 'middle';
    if (icon && r.w >= 150) {
      var radius = small ? 16 : Math.min(24,r.h/2-8), ix = r.x + radius + (small ? 8 : 13);
      c.save(); c.translate(ix, y);
      function disc(rad,color) {
        c.fillStyle = color; c.beginPath(); c.arc(0,0,rad,0,Math.PI*2); c.fill();
      }
      disc(radius+1, gold ? '#a45324' : '#0a1b23');
      disc(radius,'#dbab67'); disc(radius-1.5,icon==='coal' ? '#889899' : '#102631');
      c.scale(radius/24,radius/24);
      if (icon === 'water') {
        c.beginPath(); c.moveTo(0,-16); c.bezierCurveTo(-4,-8,-11,-3,-11,4);
        c.bezierCurveTo(-11,19,11,18,11,4); c.quadraticCurveTo(11,0,0,-16);
        c.fillStyle = '#62d5e6'; c.fill(); c.strokeStyle = '#b4faff'; c.lineWidth = 1.6; c.stroke();
        c.strokeStyle = '#f0ffff'; c.lineWidth = 2; c.beginPath(); c.arc(0,4,7,1.8,3.5); c.stroke();
      } else if (icon === 'coal') {
        var piece = hearthRackIcon(h.material);
        hearthDrawCoal(c, piece, 0, 0, 15 / piece.r, hearthToolTime);
      } else if (icon === 'air') {
        var air = Math.max(0, hearthBeds.boiler.air, typeof hearthTendSqueeze === 'function' ? hearthTendSqueeze() : 0);
        c.rotate(-0.18);
        c.fillStyle = '#7e3425'; c.fillRect(-13,-7+6*air,25,15-6*air);
        c.fillStyle = '#e2794e'; c.fillRect(-12,1,21,2);
        for (var k = 0; k < 2; k++) {
          var lift = k ? 6 : -10 + 7*air;
          c.fillStyle = '#ba6936'; c.fillRect(-16,lift,29,5);
          c.fillStyle = '#ffdb8c'; c.fillRect(-16,lift,29,2);
        }
        c.fillStyle = '#dbc988'; c.fillRect(12,-1,6,5);
      } else hearthDrawStriker(c,-2,0,0.7,hearthToolPulse);
      c.restore();
      var key = {fill:'W',drop:'C',light:'F',pump:'B'}[action], keyW = key && r.w>=230 && !isMobile ? 49 : 0;
      if (keyW) {
        var keyX = r.x + r.w-28;
        c.fillStyle = gold ? '#b86d33' : '#11262e';
        hearthChamfer(c,keyX-12,y-11,24,24,3); c.fill();
        c.strokeStyle = gold ? '#fff3ae' : '#859b8f'; c.lineWidth = 1;
        hearthChamfer(c,keyX-11.5,y-11.5,23,22,3); c.stroke();
        hearthText(c,key,keyX,y,13,'#fff4d7','center');
      }
      var x = ix + radius + (small ? 9 : 14), width = r.x+r.w-x-keyW-9;
      c.font = 'bold ' + (small ? 14 : r.w>=245 ? 19 : 16) + 'px ' + bathFace;
      c.fillStyle = ink; c.textAlign = 'left'; c.fillText(title,x,y-(small?6:9),width);
      c.fillStyle = gold ? '#673916' : '#b4dfd7';
      c.font = (small ? 11 : 13) + 'px ' + bathFace;
      c.fillText(detail,x,y+(small?8:12),width);
    } else if (icon) {
      c.textAlign = 'center'; c.font = 'bold 13px ' + bathFace;
      c.fillStyle = ink; c.fillText(title,r.x+r.w/2,y-7,r.w-10);
      c.fillStyle = gold ? '#673916' : '#b4dfd7'; c.font = '11px ' + bathFace;
      c.fillText(detail,r.x+r.w/2,y+8,r.w-10);
    } else {
      var die = title === 'Back' ? 'back' : action;
      var sz = bathDies[die] && r.w>=75 ? (r.w>125?24:r.w>88?18:15) : 0;
      c.font = 'bold ' + (r.w>125?16:r.w>88?13:12) + 'px ' + bathFace;
      var tw = Math.min(c.measureText(title).width, r.w-sz-(sz?20:10)), gap = sz ? r.w>125 ? 9 : 4 : 0;
      var left = r.x + (r.w-sz-gap-tw)/2;
      if (sz) bathEngrave(c,die,left+sz/2,y,sz,gold ? ink : '#f9c572',gold ? ink : '#9de7db');
      c.fillStyle = ink; c.textAlign = 'left'; c.fillText(title,left+sz+gap,y+0.5,tw);
    }
    if (action === 'pump' && hearthBeds.boiler.air > 0.03) {
      c.fillStyle = active ? '#884322' : '#5cdcce';
      c.fillRect(r.x+7,r.y+r.h-7,(r.w-14)*hearthBeds.boiler.air,2);
    }
    c.restore();
    hearthButtons.push(Object.assign({action:action}, r));
  }

  function hearthDrawStation(c) {
    var L = hearthRoomLayout(), r = L.station, box = L.box, bed = hearthBeds.boiler;
    c.save(); c.setTransform(dpr, 0, 0, dpr, 0, 0);
    // The slate masonry continues behind the boiler down to the floor.
    bathWash(c,r.x,r.y,r.w,r.h,['#11161f00','#11132133','#090e1b8a']);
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
      bathControl(c, L.tools[0], 'hose', hose && !bathTool.shower ? 'Stow hose' : 'Hose', '', hose && !bathTool.shower);
      bathControl(c, L.tools[1], 'tool-spray', hose && bathTool.shower ? 'Stow spray' : 'Shower', '', hose && bathTool.shower);
      bathControl(c, L.tools[2], 'claw', claw ? 'Stow claw' : 'Claw', claw);
      if (claw) bathControl(c, L.tools[3], 'tool-grip', bathTool.held ? 'Drop guest' : 'Grab guest', !!bathTool.held);
      else bathControl(c, L.tools[3], 'hand', 'Tongs', false);
      bathControl(c, L.water, 'liquids', 'Tanks', a === 'liquids');
      bathControl(c, L.ash, 'ash', hearthHand.rake ? 'Raking' : 'Rake ash', a === 'ash');
      bathControl(c, L.pump, 'poker', 'Fire poker', false);
      bathControl(c, L.tools[4], 'tools', 'Back', false);
    } else {
      bathControl(c, L.fill, 'fill', bathTap.left ? 'Stop tap' : bathTap.settle ? 'Filling…' : adding ? 'Add water' : 'Fill tub', remaining, a === 'fill' || !!bathTap.left, 'water');
      bathControl(c, L.bin, 'drop', 'Add ' + name, stock, a === 'drop' || (hearthHand.mode === 'fuel' && !guide.fuel), 'coal');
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
