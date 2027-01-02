  /* ---- Fuel placement, hand-struck sparks and the travelling grate ---- */
  var hearthHand = { mode: 'fuel', material: 'coal', x: 0, y: 0, visible: false,
    tools: false, rack: false, rackPage: 0, silos: false, preview: null, pointer: null, downX: 0, downY: 0, stroke: 0, sparks: [], rake: null, ashFall: [] };
  var hearthOverlayCanvas = null, hearthOverlayCtx = null;
  function hearthOverlayHide() { if (hearthOverlayCanvas) hearthOverlayCanvas.style.display = 'none'; }
  function hearthOverlayContext(fallback) {
    // GPU flames have their own DOM surface. Tools and trays must composite
    // above that surface, while the vessel and fuel stay beneath the fire.
    if (!hearthOverlayCanvas) {
      try {
        hearthOverlayCanvas = document.createElement('canvas');
        hearthOverlayCanvas.setAttribute('aria-hidden', 'true');
        hearthOverlayCtx = hearthOverlayCanvas.getContext('2d');
        if (!hearthOverlayCtx) { hearthOverlayCanvas = null; return fallback; }
        hearthOverlayCanvas.style.cssText = 'position:absolute;pointer-events:none;z-index:10;display:none;';
        canvas.parentNode.appendChild(hearthOverlayCanvas);
      } catch (e) { hearthOverlayCanvas = null; hearthOverlayCtx = null; return fallback; }
    }
    var r = canvas.getBoundingClientRect(), parent = canvas.parentNode.getBoundingClientRect();
    var layer = hearthOverlayCanvas, c = hearthOverlayCtx;
    if (layer.width !== canvas.width) layer.width = canvas.width;
    if (layer.height !== canvas.height) layer.height = canvas.height;
    layer.style.left = (r.left - parent.left) + 'px'; layer.style.top = (r.top - parent.top) + 'px';
    layer.style.width = r.width + 'px'; layer.style.height = r.height + 'px'; layer.style.display = 'block';
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, layer.width, layer.height);
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    return c;
  }
  function hearthHandReset() {
    hearthHand.tools = false; hearthHand.pointer = null; hearthHand.visible = false; hearthHand.rack = false; hearthHand.silos = false;
    hearthHand.rackPage = 0; hearthHand.preview = null; hearthHand.sparks = []; hearthHand.rake = null; hearthHand.ashFall = [];
  }
  function hearthSelectMaterial(id) {
    if (HEARTH_MATERIAL_ORDER.indexOf(id) < 0) return false;
    // Keep the current stack and the rack open when inspecting empty bins.
    if (hearthMaterialCount(id) < 1) {
      bathSetNotice(hearthEmptyNotice(id));
      return false;
    }
    hearthCancelDrag(); bathToolReset(); hearthHand.material = id;
    hearthHand.mode = 'fuel'; hearthHand.tools = false; hearthHand.rack = false; hearthHand.preview = null;
    bathNoticeT = 0; sfxPlay('ui-click'); return true;
  }
  function hearthHandPoint(p, touch) {
    // The preview and the realized piece share this exact point and hull.
    var box = hearthRoomLayout().box, ox = touch ? 0 : 14, oy = touch ? 0 : -16;
    var at = { x: (p.x + ox - box.x) * HEARTH_WIDTH / box.w,
      y: HEARTH_TOP + (p.y + oy - box.y) * HEARTH_HEIGHT / box.h,
      sx: p.x + ox, sy: p.y + oy };
    if (hearthHand.mode !== 'fuel') return at;
    // Close to the liner, tuck the whole preview against the wall. Keep
    // far misses outside, so releasing a drag away from the fire cancels it.
    if (!hearthPlacementPointInside(at)) {
      var x = (p.x - box.x) * HEARTH_WIDTH / box.w;
      var y = HEARTH_TOP + (p.y - box.y) * HEARTH_HEIGHT / box.h;
      if (!hearthChamberContains(x, y, Math.min(16, 6 * HEARTH_WIDTH / box.w))) return at;
      at.x = x; at.y = y;
    }
    var preview = hearthHandPreview();
    preview.x = at.x; preview.y = Math.max(hearthChamberCeiling + preview.r, at.y);
    hearthContainBody(hearthBeds.boiler, preview);
    // In the narrow tip of either wing the two wall normals oppose one
    // another. Slide down the cheek until the entire piece has clearance.
    for (var n = 0; n < 4 && preview.y < HEARTH_TOP && !hearthChamberBodyContains(preview, 0.5); n++) {
      preview.y += preview.r * 0.5;
      hearthContainBody(hearthBeds.boiler, preview);
    }
    at.x = preview.x; at.y = preview.y;
    at.sx = box.x + at.x * box.w / HEARTH_WIDTH;
    at.sy = box.y + (at.y - HEARTH_TOP) * box.h / HEARTH_HEIGHT;
    return at;
  }
  function hearthHandPreview() {
    var h = hearthHand, next = hearthBeds.boiler.nextId;
    if (!h.preview || h.preview.id !== next || h.preview.material !== h.material)
      h.preview = hearthFuelPreview(h.material, 'boiler');
    return h.preview;
  }
  function hearthPlacementPointInside(p) { return hearthChamberContains(p.x,p.y,0); }
  function hearthPlacementValid(p) {
    if (!hearthPlacementPointInside(p)) return false;
    var body = hearthHandPreview();
    body.x = p.x; body.y = p.y; hearthWorldHull(body);
    // A drop creates this hull at the cursor even inside the existing pile.
    // The contact solver separates overlapping pieces on its next steps.
    return hearthChamberBodyContains(body,0.5);
  }
  function hearthPlaceSelected(p, touch, velocity) {
    var at = hearthHandPoint(p, touch), box = hearthRoomLayout().box;
    if (!hearthPlacementValid(at)) { bathSetNotice('Drop the piece inside the firebox.'); return false; }
    return hearthReleaseFuel(at, velocity ? velocity.vx * HEARTH_WIDTH / box.w * 0.45 : 0,
      velocity ? velocity.vy * HEARTH_HEIGHT / box.h * 0.45 : 0);
  }
  function hearthSelectStriker() {
    hearthCancelDrag(); bathToolReset(); hearthHand.rack = false; hearthHand.mode = 'striker';
    bathSetNotice('Swipe above the fuel to shower it with sparks.');
  }
  function hearthCastSparks(p, dx, dy, target) {
    if (!hearthHasTool('flint') || !hearthHasTool('steel')) {
      bathSetNotice('Mine stone to find flint. The striker is here.'); return false;
    }
    var box = hearthRoomLayout().box;
    var x = (p.x - box.x) * HEARTH_WIDTH / box.w, y = HEARTH_TOP + (p.y - box.y) * HEARTH_HEIGHT / box.h;
    if (!hearthChamberContains(x, y, 3) || hearthHand.sparks.length >= 160) return false;
    var impulse = Math.min(1.8, Math.max(0.65, Math.hypot(dx, dy) / 18));
    var count = target ? 33 : 18;
    for (var i = 0; i < count && hearthHand.sparks.length < 160; i++) {
      var seed = hearthSeed(hearthToolTime * 147 + i * 31);
      var vx = (seed - 0.5) * 125 + Math.sign(dx) * 20, vy = 45 + hearthSeed(seed * 113) * 95;
      if (target) {
        // Fan out from the centre first so a nearly full spark pool still aims true.
        vx = target.vx + (i % 2 ? -1 : 1) * (i + seed) * 7;
        vy += Math.max(0, target.vy) + 72;
      }
      hearthHand.sparks.push({ x: x, y: y, ox: x, oy: y, vx: vx, vy: vy, life: 0.8 + seed * 0.5, energy: impulse });
    }
    hearthToolPulse = 1;
    var bed = hearthBeds.boiler;
    if (bed.time >= (bed.nextScrape || 0)) {
      sfxPlay('hearth-flint', { gain: target ? .54 : .21 + .13 * impulse, rate: .87 + .12 * impulse, pan: -.28 });
      bed.nextScrape = bed.time + .095;
    }
    return true;
  }
  function hearthRakeStart() {
    if (hearthHand.rake) return;
    var inset = hearthChamberInset(HEARTH_FLOOR);
    hearthHand.rake = { time: 0, duration: 1.35, x: inset - 18, from: inset - 18,
      to: HEARTH_WIDTH - inset + 18, hit: {}, removed: 0 };
    hearthHand.rack = false; sfxPlay('hearth-rake', { gain: .37, pan: -.28, jitter: 0 });
  }
  function hearthHandTick(dt) {
    var h = hearthHand, bed = hearthBeds.boiler, steps = Math.max(1, Math.ceil(dt * 120)), step = dt / steps;
    // Contacts drive this second, lower clack. Suppress settling chatter.
    if (bathMode && !bathFading && bed.impact > 0.28 && bed.impact > (bed.lastImpact || 0) &&
        bed.time >= (bed.nextClack || 0)) {
      sfxPlay('hearth-coal', { gain: .55 * bed.impact, rate: 1.11 - .24 * bed.impact, pan: -.28 });
      bed.nextClack = bed.time + 0.11;
    }
    bed.lastImpact = bed.impact;
    for (var sub = 0; sub < steps; sub++) for (var i = h.sparks.length - 1; i >= 0; i--) {
      var s = h.sparks[i]; s.ox = s.x; s.oy = s.y; s.life -= step;
      s.vy += 520 * step; s.x += s.vx * step; s.y += s.vy * step;
      if (s.life <= 0 || !hearthChamberContains(s.x, s.y, 3)) { h.sparks.splice(i, 1); continue; }
      var hit = null;
      for (var j = 0; j < bed.chunks.length; j++) {
        var b = bed.chunks[j];
        if (!b.held && hearthInside(b, s.x, s.y, 2)) { hit = b; break; }
      }
      if (hit) { if (hearthIgniteAt('boiler', s.x, s.y, s.energy, hit)) saveNow('hearth-spark'); h.sparks.splice(i, 1); }
    }
    var rake = h.rake;
    if (rake) {
      var before = rake.x; rake.time = Math.min(rake.duration, rake.time + dt);
      var t = rake.time / rake.duration; rake.x = rake.from + (rake.to - rake.from) * (t * t * (3 - 2 * t));
      for (var i = 0; i < bed.chunks.length; i++) {
        var b = bed.chunks[i];
        if (b.held || rake.hit[b.id] || b.x + b.r < before - 18 || b.x - b.r > rake.x + 18 || b.y + b.r < HEARTH_FLOOR - 42) continue;
        rake.hit[b.id] = true;
        b.vx += 28; b.vy -= 55 + 25 * hearthSeed(b.id); b.spin += (hearthSeed(b.id + 71) - 0.5) * 1.8;
      }
      for (var i = bed.ash.length - 1; i >= 0; i--) {
        var g = bed.ash[i];
        if (g.x < before - 22 || g.x > rake.x + 22 || g.y < HEARTH_FLOOR - 34) continue;
        rake.removed += g.kg; bed.ash.splice(i, 1);
        if (h.ashFall.length < 72) h.ashFall.push({ x: g.x, y: HEARTH_FLOOR + 1, vy: 30, life: 0.6, seed: g.seed });
      }
      bed.ashLoad = Math.min(0.92, hearthAshMass(bed) / 0.025);
      if (rake.time === rake.duration) {
        if (bathMode && !bathFading && !bathNoticeT && h.tools)
          bathSetNotice(rake.removed ? 'Ash cleared. Air can flow through the grate.' :
            bed.ash.length ? 'Let the ash settle on the grate, then rake again.' : 'The grate is clear.');
        h.rake = null; saveNow('hearth-rake');
      }
    }
    for (var i = h.ashFall.length - 1; i >= 0; i--) {
      var g = h.ashFall[i]; g.life -= dt; g.vy += dt * 160; g.y += g.vy * dt;
      if (g.life <= 0) h.ashFall.splice(i, 1);
    }
  }
  function hearthDrawStriker(c, x, y, scale, stroke) {
    c.save(); c.translate(x, y); c.scale(scale, scale);
    c.fillStyle = BLD.outline; c.beginPath(); c.moveTo(-19, 7); c.lineTo(-10, -12); c.lineTo(7, -8);
    c.lineTo(14, 9); c.lineTo(-6, 16); c.closePath(); c.fill();
    c.fillStyle = '#777878'; c.fill(); c.strokeStyle = BLD.outline; c.lineWidth = 3; c.stroke();
    c.beginPath();c.moveTo(-16,5);c.lineTo(-9,-9);c.lineTo(-3,-5);c.lineTo(0,6);c.lineTo(-7,10);c.closePath();
    c.fillStyle='#a9a599';c.fill();
    c.fillStyle='#ccc3a7';c.fillRect(-11,-5,4,3);
    c.beginPath();c.moveTo(-1,-6);c.lineTo(4,-7);c.lineTo(11,7);c.lineTo(1,8);c.closePath();
    c.fillStyle='#565158';c.fill();
    // Curved steel striker with a bound handle. Same silhouette on the
    // shelf, in the hand and in the toolbar.
    c.beginPath();c.moveTo(7+stroke*8,-14);c.lineTo(20,-9);
    c.quadraticCurveTo(27,1,15,10);c.lineTo(9,10);
    c.lineCap='round';c.strokeStyle=BLD.outline;c.lineWidth=8;c.stroke();
    c.strokeStyle='#888c89';c.lineWidth=4;c.stroke();
    c.strokeStyle='#c9c6aa';c.lineWidth=1;c.stroke();
    c.translate(21,0);c.rotate(.35);
    c.fillStyle='#251e20';c.fillRect(-4,-8,9,14);
    c.fillStyle='#884d32';c.fillRect(-3,-7,7,12);
    c.fillStyle='#ba7950';c.fillRect(-2,-7,2,12);
    c.fillStyle='#4e3226';c.fillRect(-3,-4,7,1);c.fillRect(-3,1,7,1);
    c.restore();
  }
  function hearthFuelRackRect(L) {
    // The usual tray stops above the readings. With the browser bars
    // open, temporarily use that space too, keeping every row tappable.
    if (L.h < 321) {
      var tw = Math.min(464, L.w - 24), th = Math.min(270, Math.floor(L.h) - 10);
      return { x: Math.round((L.w - tw) / 2), y: Math.floor((L.h - th) / 2) - 1, w: tw, h: th };
    }
    var w = Math.min(392, L.w - 24), h = Math.min(324, Math.max(255, L.h - 65));
    return { x: L.compact ? Math.round((L.w-w)/2) : L.controls.x,
      y: Math.max(6, Math.round((L.h - h - (L.compact?54:74))/2)), w:w, h:h };
  }
  // Keep catalog illustrations stable as differently shaped pieces leave the
  // bunker. The preview in the firebox still uses the next actual hull.
  var hearthRackIcons = Object.create(null);
  function hearthRackIcon(id) {
    if (!hearthRackIcons[id]) {
      var seed = {coal:1, methaneice:16, amber:4, sulfur:9, copper:17, malachite:21}[id] || 1;
      hearthRackIcons[id] = hearthCreateChunk(hearthBeds.boiler, seed, HEARTH_WIDTH/2, 84, id);
    }
    return hearthRackIcons[id];
  }
  function bathTrayFace(c,r) {
    function plate(x,y,w,h,color) {
      c.fillStyle = color; hearthChamfer(c,x,y,w,h,5); c.fill();
    }
    plate(r.x-3, r.y-3, r.w+6, r.h+9, '#0c1115');
    plate(r.x-2, r.y-2, r.w+4, r.h+5, '#b97a45');
    plate(r.x-2, r.y, r.w+4, r.h+3, '#613822');
    plate(r.x+2, r.y+2, r.w-4, r.h-4, '#142830');
    var header = c.createLinearGradient(0, r.y+3, 0, r.y+58);
    header.addColorStop(0, '#334e52'); header.addColorStop(1, '#1d373e');
    plate(r.x+3, r.y+3, r.w-6, 54, header);
    c.fillStyle = '#b1824e'; c.fillRect(r.x+10, r.y+56, r.w-20, 1);
  }
  function hearthDrawFuelRack(c, L) {
    if (!hearthHand.rack) return;
    var r = hearthFuelRackRect(L), h = hearthHand, free = hearthDevSupplies();
    var face = typeof bathFace !== 'undefined' ? bathFace : UI_FONT;
    var notes = { coal:'Steady heat', methaneice:'Hot blue flare', amber:'Hot gold flare',
      sulfur:'Low blue flame', copper:'Green tint', malachite:'Turquoise tint' };
    var pages = Math.ceil(HEARTH_MATERIAL_ORDER.length / 6), first = h.rackPage * 6;
    var foot = pages > 1 ? 54 : r.h < 240 ? 7 : 33, detail = 'Tints color the fire without adding heat.';
    var cols = r.h < 213 ? 3 : 2;
    var cw = (r.w - 20 - 6 * (cols - 1)) / cols;
    var cellH = Math.floor((r.h - 62 - foot - (6/cols - 1)*6) / (6/cols));
    c.save();
    function plate(x, y, w, height, color) {
      c.fillStyle = color; hearthChamfer(c, x, y, w, height, 5); c.fill();
    }
    bathTrayFace(c,r);
    c.textAlign = 'left'; c.textBaseline = 'middle';
    c.font = 'bold 19px '+face; c.fillStyle = '#fff0cc';
    c.fillText('Fuel rack', r.x+16, r.y+21);
    c.font = '13px '+face; c.fillStyle = '#efc888';
    c.fillText(free ? 'Unlimited' : 'Fuel & tints', r.x+16, r.y+41);
    var control = Math.min(90, (r.w - 140) * 0.5);
    bathControl(c, { x:r.x+r.w-2*control-16, y:r.y+7, w:control, h:44 }, 'hand', 'Tongs', '', false);
    bathControl(c, { x:r.x+r.w-control-10, y:r.y+7, w:control, h:44 }, 'close-tray', 'Close', '', false);
    for (var i = 0; i < 6 && first + i < HEARTH_MATERIAL_ORDER.length; i++) {
      var id = HEARTH_MATERIAL_ORDER[first + i], count = hearthMaterialCount(id);
      var cell = { x:r.x+10+i%cols*(cw+6), y:r.y+62+Math.floor(i/cols)*(cellH+6),
        w:cw, h:cellH, action:'fuel:'+id };
      var chosen = count && h.material === id, hover = h.visible && !bathToolTouchControls() && hearthContains(cell,h.x,h.y);
      var empty = !count && bathNoticeT > 0 && bathNotice === hearthEmptyNotice(id);
      if (hover) {
        var spec = hearthMaterial(id);
        detail = spec.role === 'fuel' ? spec.label+'   Heat '+spec.heat+'/5   Burn rate '+spec.burn+'/5' :
          notes[id] + ' in a hot fire. Add fuel for heat.';
      }
      var x = cell.x, y = cell.y + (hearthPress && hearthPress.action === cell.action ? 2 : 0);
      var inset = cw < 155 ? 35 : 44, mid = y+cellH/2;
      plate(x-1, y-1, cw+2, cellH+3, '#0c171c');
      plate(x, y, cw, cellH, chosen ? '#90e3c9' : hover || empty ? '#edbc78' : count ? '#967a59' : '#41545b');
      var fill = c.createLinearGradient(0,y,0,y+cellH);
      fill.addColorStop(0, chosen ? '#346860' : hover ? '#3d5558' : count ? '#344d54' : '#263b43');
      fill.addColorStop(1, chosen ? '#204a45' : count ? '#20383e' : '#192f36');
      plate(x+1, y+1, cw-2, cellH-2, fill);
      var icon = hearthRackIcon(id);
      c.save();
      if (!count && !hover) c.globalAlpha = 0.64;
      hearthDrawCoal(c, icon, x+inset/2+1, mid, (inset-9)/(2*icon.r), hearthToolTime);
      c.restore();
      c.textAlign = 'left'; c.textBaseline = 'middle';
      c.fillStyle = count ? '#fff4da' : '#c0cfcd';
      c.font = 'bold '+(cellH >= 58 ? 16 : 14)+'px '+face;
      c.fillText(hearthMaterial(id).label, x+inset, mid-9, cw-inset-9);
      c.fillStyle = chosen ? '#a6efd7' : count ? '#eed5a6' : '#a4b9bb';
      c.font = '13px '+face;
      c.fillText(empty ? 'Out of stock' : notes[id], x+inset, mid+10, cw-inset-44);
      hearthText(c, free ? '∞' : count > 999 ? '999+' : '×'+count, x+cw-9, mid+10, 12,
        count ? '#a6efd7' : empty ? '#edbc78' : '#c3b6a2','right');
      hearthButtons.push(cell);
    }
    if (pages > 1) {
      hearthButton(c, { x: r.x + 6, y: r.y + r.h - 50, w: 76, h: 44 }, 'BACK', 'fuel-prev', first > 0);
      hearthText(c, (h.rackPage + 1) + ' / ' + pages, r.x + r.w / 2, r.y + r.h - 28, 11, BLD.cream, 'center');
      hearthButton(c, { x: r.x + r.w - 82, y: r.y + r.h - 50, w: 76, h: 44 }, 'NEXT', 'fuel-next', first + 6 < HEARTH_MATERIAL_ORDER.length);
    } else if (foot > 7) {
      c.font = '13px '+face; c.fillStyle = '#e6d2ab'; c.textAlign = 'center';
      c.fillText(detail, r.x+r.w/2, r.y+r.h-17, r.w-20);
    }
    c.restore();
  }
  function hearthDrawHand(c, L) {
    var h = hearthHand, box = L.box;
    hearthDrawQuickStrike(c, box);
    c.save(); c.translate(box.x, box.y); c.scale(box.w / HEARTH_WIDTH, box.h / HEARTH_HEIGHT); c.translate(0, -HEARTH_TOP);
    c.lineWidth = Math.max(2, 1.3 * HEARTH_WIDTH / box.w);
    for (var i = 0; i < h.sparks.length; i++) {
      var s = h.sparks[i]; c.strokeStyle = BLD.goldBase;
      c.beginPath(); c.moveTo(s.x, s.y); c.lineTo(s.x - s.vx * 0.045, s.y - s.vy * 0.045); c.stroke();
      c.fillStyle = s.life > 0.35 ? BLD.cream : BLD.goldPale;
      c.fillRect(s.x - 1.7, s.y - 1.7, 3.4, 3.4);
    }
    if (h.rake) {
      var rx = h.rake.x;
      c.strokeStyle = BLD.outline; c.lineWidth = 6; c.beginPath(); c.moveTo(rx, HEARTH_FLOOR + 8); c.lineTo(rx, HEARTH_FLOOR - 30); c.stroke();
      c.strokeStyle = BLD.metalLight; c.lineWidth = 3; c.stroke();
      c.fillStyle = BLD.metalBase; c.fillRect(rx - 16, HEARTH_FLOOR - 22, 32, 5);
      for (var t = 0; t < 5; t++) c.fillRect(rx - 15 + t * 7, HEARTH_FLOOR - 32, 3, 14);
    }
    for (var i = 0; i < h.ashFall.length; i++) {
      var g = h.ashFall[i]; c.globalAlpha = Math.min(1, g.life * 3); c.fillStyle = BLD.stoneLight;
      c.fillRect(g.x, g.y, 3, 2);
    }
    c.restore();
    if (!h.visible || hearthDrag || h.rack || h.silos || bathTool.mode || gamePaused || bathFading) return;
    // A released finger has no hover location. Do not leave the next lump
    // hovering over the one that just dropped, or the striker in midair.
    if (bathToolTouchControls() && !hearthPress && h.pointer === null) return;
    var carrying = hearthPress && hearthPress.action === 'drop' && hearthPress.dragging;
    if (!carrying && !hearthPress && h.pointer === null && h.mode !== 'hand' &&
        typeof hearthTendAt === 'function' && hearthTendAt(h)) return;
    if (!carrying && hearthButtons.some(function (b) { return hearthContains(b, h.x, h.y); })) return;
    if (h.mode === 'fuel') {
      var at = hearthHandPoint({ x: h.x, y: h.y }, bathToolTouchControls());
      if (!hearthPlacementPointInside(at)) {
        if (carrying) {
          hearthDrawCoal(c, hearthHandPreview(), at.sx, at.sy, Math.max(0.58, box.w / HEARTH_WIDTH), hearthToolTime);
          c.save(); c.strokeStyle = BLD.goldPale; c.lineWidth = 1.5;
          hearthCasingPath(c, hearthCasingProfile(box, true), true); c.stroke(); c.restore();
        }
        return;
      }
      var valid = hearthPlacementValid(at) && hearthBeds.boiler.chunks.length < HEARTH_CAP && hearthMaterialCount(h.material) > 0;
      c.save();
      c.translate(box.x, box.y); c.scale(box.w / HEARTH_WIDTH, box.h / HEARTH_HEIGHT); c.translate(0, -HEARTH_TOP);
      hearthDrawFuelGhost(c, hearthHandPreview(), at.x, at.y, hearthToolTime, valid, HEARTH_WIDTH / box.w); c.restore();
      c.strokeStyle = valid ? BLD.cream : UIT_RED; c.lineWidth = 1;
      c.beginPath(); c.moveTo(at.sx - 4, at.sy); c.lineTo(at.sx + 4, at.sy); c.moveTo(at.sx, at.sy - 4); c.lineTo(at.sx, at.sy + 4); c.stroke();
    } else if (h.mode === 'striker' && hearthPlacementPointInside(hearthHandPoint({ x: h.x, y: h.y }, true))) {
      c.save(); c.globalAlpha = h.pointer === null ? 0.7 : 1;
      hearthDrawStriker(c, h.x, h.y, 0.9, Math.sin(h.stroke * 0.2)); c.restore();
    }
  }
  function bathLitresText(count) {
    return (count % 100 ? (count/100).toFixed(2).replace(/0$/, '') : count/100) + ' L';
  }
  function hearthDrawLiquidRack(c, L) {
    if (!hearthHand.silos) return;
    var r=hearthFuelRackRect(L), selected=bathSilos.selected, free=hearthDevSupplies();
    var recovered=!free && (bathSiloRecovered(3) || bathSiloRecovered(4));
    var rare=siphon.tank[3] || siphon.tank[4];
    // At very low heights dock both transfer controls next to Close
    // and keep the same three tanks and five choices underneath.
    var tight=r.h<255;
    var cw=(r.w-28)/3, bottom=r.y+r.h-53, choices=tight?r.y+r.h-99:bottom-94;
    var h=Math.max(44,choices-r.y-64), types=liquidCatalog;
    c.save(); bathTrayFace(c,r);
    c.font='bold 19px '+bathFace; c.fillStyle='#fff0cc'; c.textAlign='left'; c.textBaseline='middle';
    c.fillText('Liquid tanks',r.x+15,r.y+20,tight?r.w-324:r.w-136);
    c.fillStyle='#efc888'; c.font='13px '+bathFace;
    var load=siphon.tank.reduce(function(n,v){return n+v;},0);
    c.fillText('Rig   '+bathLitresText(load)+' / '+bathLitresText(siphon.capacity),r.x+15,r.y+41,tight?r.w-324:r.w-130);
    bathControl(c,{x:r.x+r.w-92,y:r.y+7,w:82,h:44},'close-tray','Close');
    c.textAlign='left';
    function cell(action,x,y,height,on,empty,width) {
      var w=width||cw, hit={action:action,x:x,y:y,w:w,h:height};
      var hover=hearthHand.visible && !bathToolTouchControls() && hearthContains(hit,hearthHand.x,hearthHand.y);
      var down=hearthPress && hearthPress.action===action;
      c.fillStyle=on?'#91eed6':hover?'#ffc476':empty?'#435b61':'#bf9569';
      hearthChamfer(c,x,y,w,height,5); c.fill();
      c.fillStyle=down?'#10262f':on?'#20504f':hover?'#375058':empty?'#192e36':'#233c45';
      hearthChamfer(c,x+1,y+1,w-2,height-2,4); c.fill();
      hearthButtons.push(hit);
    }
    for (var i=0;i<BATH_SILO_COUNT;i++) {
      var tank=bathSiloTank(i), x=r.x+10+i*(cw+4), y=r.y+60;
      var info=tank.count && types[tank.type], m=y+h/2;
      cell('silo-'+i,x,y,h,info&&tank.type===selected,!info);
      drawBathSilo(c,i,x+6,m-Math.min(36,h/2-3),36,Math.min(72,h-6),{labels:false});
      c.font='bold 14px '+bathFace; c.fillStyle=info?'#ffefd4':'#b2c7c5';
      c.fillText(info?info.name:'Empty',x+48,m-8,cw-54);
      c.font='13px '+bathFace; c.fillStyle='#a5e0d8';
      c.fillText(bathLitresText(tank.count),x+48,m+9,cw-54);
    }
    for(var type=0;type<5;type++) {
      var x=r.x+10+(type%3)*(cw+4), y=choices+Math.floor(type/3)*47;
      var id='liquid:'+type, n=bathLiquidCount(type), stocked=free||n;
      var width=cw, saved=bathSiloRecovered(type);
      var detail=n?bathLitresText(n):'Empty';
      if (castNeedsBasin(type)) {
        detail=!n?'Cast basin only':bathLitresText(n)+(saved ? (saved===n?' saved':' total') : ' in rig');
        // Old saves get a separate Take control. Tapping the liquid itself
        // always connects the hose, as it does for the other three choices.
        if (recovered) {
          width=(r.w-24)/2; x=r.x+10+(type-3)*(width+4);
          if (saved) {
            bathControl(c,{x:x+width-50,y:y,w:50,h:44},'reclaim:'+type,'Take');
            width-=54;
          }
        }
      }
      cell(id,x,y,44,type===selected&&stocked,!stocked,width);
      c.fillStyle=types[type].color; c.beginPath(); c.arc(x+15,y+22,5,0,Math.PI*2); c.fill();
      c.strokeStyle='#ffebbd'; c.lineWidth=1; c.stroke();
      c.fillStyle=stocked?'#fff4da':'#b6c9c8'; c.font='bold 14px '+bathFace;
      c.fillText(types[type].name,x+28,y+14,width-34);
      c.fillStyle=stocked?'#9ce7d2':'#9badb1'; c.font='12px '+bathFace;
      c.fillText(free?'Unlimited':detail,x+28,y+31,width-34);
    }
    if (!recovered) {
      var mid=r.x+r.w-10-cw/2;
      c.textAlign='center'; c.font='12px '+bathFace; c.fillStyle='#c6d8d2';
      c.fillText(rare?'Nectar + Lumen':'Hose supply',mid,choices+61,cw-4);
      c.font='bold 14px '+bathFace; c.fillStyle='#ffd28b';
      c.fillText(rare?'Cast basin only':types[selected].name,mid,choices+78,cw-4);
    }
    var half=tight ? 102 : (r.w-26)/2;
    var left=tight ? r.x+r.w-308 : r.x+10;
    if (tight) bottom=r.y+7;
    bathControl(c,{x:left,y:bottom,w:half,h:44},'silo-store','Unload rig');
    var hose=castNeedsBasin(selected);
    bathControl(c,{x:left+6+half,y:bottom,w:half,h:44},hose?'hose-selected':'silo-take',
      (hose?'Spray ':'Take ')+types[selected].name.toLowerCase());
    c.restore();
  }
  function hearthDrawOverlays(c) {
    if (gamePaused || bathFading) { hearthOverlayHide(); return; }
    c = hearthOverlayContext(c);
    var L = hearthRoomLayout(), first = hearthButtons.length;
    if (typeof hearthTendForeground === 'function') hearthTendForeground(c, L);
    hearthDrawHand(c,L);
    if (hearthHand.rack || hearthHand.silos) {
      c.fillStyle='rgba(6,16,23,0.48)'; c.fillRect(0,0,L.w,L.h);
      hearthDrawFuelRack(c,L); hearthDrawLiquidRack(c,L);
    }
    if (hearthHand.rack || hearthHand.silos) hearthButtons = hearthButtons.slice(first);
  }
