  /* ---- Bathhouse: direct manipulation of the side boiler ---- */
  var hearthView = 'bath';
  var bathBoilerHover = false;
  var hearthButtons = [], hearthDrag = null, hearthPress = null;
  var hearthJob = { stage: 'empty', heat: 0, hits: 0, quench: 0 };
  var hearthToolTime = 0, hearthToolPulse = 0, hearthQuenchSteam = 0;
  var hearthBinCoals = [];

  function hearthRoomReset() {
    hearthCancelDrag();
    hearthReset(); forgeResourcesReset(); hearthHandReset(); hearthHand.mode = 'fuel'; hearthHand.material = 'coal';
    hearthView = 'bath'; hearthButtons = []; hearthPress = null;
    hearthJob = { stage: 'empty', heat: 0, hits: 0, quench: 0 };
    hearthToolTime = 0; hearthToolPulse = 0; hearthQuenchSteam = 0;
  }
  function hearthRoomSave() {
    return { beds: hearthSave(), stock: forgeResourcesSave(), job: Object.assign({}, hearthJob), material: hearthHand.material };
  }
  function hearthRoomRestore(data, legacyFire) {
    hearthDrag = null; hearthPress = null; hearthClearBoilerHover(); hearthHandReset();
    hearthHand.material = data && HEARTH_MATERIAL_ORDER.indexOf(data.material) >= 0 ? data.material : 'coal'; hearthHand.mode = 'fuel';
    hearthReset(); forgeResourcesReset();
    hearthView = 'bath'; hearthButtons = [];
    hearthToolTime = 0; hearthToolPulse = 0; hearthQuenchSteam = 0;
    hearthJob = { stage: 'empty', heat: 0, hits: 0, quench: 0 };
    if (data) {
      hearthRestore(data.beds); forgeResourcesRestore(data.stock);
      var j = data.job;
      if (j && ['heating', 'hammer', 'quench', 'cooling', 'ready'].indexOf(j.stage) >= 0) {
        hearthJob = { stage: j.stage, heat: Math.max(0, Math.min(1, Number(j.heat) || 0)),
          hits: Math.max(0, Math.min(3, Math.floor(Number(j.hits) || 0))),
          quench: Math.max(0, Math.min(3, Number(j.quench) || 0)) };
      }
    } else if (legacyFire > 0) {
      // A paid-for old stove charge becomes fuel once, without charging again.
      var left = Math.min(240, legacyFire);
      while (left > 0) {
        var b = hearthAddChunk('boiler', HEARTH_WIDTH / 2 - 98 + hearthBeds.boiler.chunks.length * 39, 150);
        if (!b) break;
        b.fuel = Math.min(1, left / b.life); b.lit = true; b.heat = 0.85;
        b.volatile = null; hearthFuelState(b); hearthMass(b);
        left -= b.life;
      }
      hearthBeds.boiler.heat = 0.85;
      hearthMeasure(hearthBeds.boiler);
    }
  }
  function hearthRoomTick(dt) {
    // The retired forge remains in the save, including paid fuel and unfinished
    // work. Only the live boiler advances, so those old resources stay intact.
    if (typeof dt !== 'number' || !isFinite(dt) || dt <= 0) return;
    dt = Math.min(dt, 0.25);
    var bed = hearthBeds.boiler;
    bed.bank = Math.min(0.25, bed.bank + dt);
    while (bed.bank + 1e-10 >= HEARTH_STEP) {
      hearthStepBed(bed); bed.bank = Math.max(0, bed.bank - HEARTH_STEP);
    }
    hearthFireTick(dt); hearthHandTick(dt);
    // The boiler keeps running while the player mines. Only its real
    // combustion output in the room should reach the listener.
    if (bathMode && !bathFading && !gamePaused && bed.power > .004 && typeof sfxLoop === 'function') {
      var fire = Math.sqrt(bed.power);
      sfxLoop('hearth-fire', { gain: (.25 + .11 * bed.air) * fire, pitch: .84 + .15 * bed.air + .09 * fire,
        filter: 1130 + 1750 * fire + 770 * bed.air, pan: -.3, ramp: .24 });
      bed.fireAudible = true;
    } else if (bed.fireAudible) {
      if (typeof sfxStopLoop === 'function') sfxStopLoop('hearth-fire', 180);
      bed.fireAudible = false;
    }
    if (typeof hearthTendTick === 'function') hearthTendTick(dt);
    hearthToolTime += dt;
    hearthToolPulse = Math.max(0, hearthToolPulse - dt * 3.6);
  }
  function hearthSetView(view) {
    if (view !== 'bath' && view !== 'boiler') return;
    bathToolReset();
    hearthCancelDrag(); hearthView = 'bath'; hearthButtons = [];
    hearthHand.tools = false; bathPtrDown = false;
    // Old callers naming the boiler still land in the single shared room.
    bathScrollT = 1e9; bathCamY = -1;
  }
  function hearthDropX() {
    var chunks = hearthBeds.boiler.chunks, mid = HEARTH_WIDTH / 2, best = mid, score = -Infinity;
    // Keep a starter cluster close enough to catch; later taps seek a low
    // nearby part of the wider bed instead of building one central tower.
    var count = chunks.filter(function (b) { return !b.held; }).length;
    if (count < 3) return mid + (count - 1) * 44;
    for (var x = 48; x < HEARTH_WIDTH - 48; x += 48) {
      var inset = Math.min(x, HEARTH_WIDTH - x), crown = HEARTH_FLOOR;
      for (var facet = 1; facet < HEARTH_CHAMBER_PROFILE.length; facet++) {
        var a = HEARTH_CHAMBER_PROFILE[facet - 1], end = HEARTH_CHAMBER_PROFILE[facet];
        if (inset < end[0]) { crown = a[1] + (end[1] - a[1]) * (inset - a[0]) / (end[0] - a[0]); break; }
      }
      for (var i = 0; i < chunks.length; i++) {
        var b = chunks[i];
        if (!b.held && Math.abs(b.x - x) < b.r + 30) crown = Math.min(crown, b.y - b.r);
      }
      var open = crown - Math.abs(x - mid) * 0.18;
      if (open > score) { score = open; best = x; }
    }
    return best;
  }
  function hearthLoadCoal(kind, x, y) {
    if (hearthBeds[kind].chunks.length >= HEARTH_CAP) { bathSetNotice('The grate is full. Rake out the spent ash.'); return null; }
    if (!forgeTake('coal', 1)) { bathSetNotice('Mine coal. The fuel locker keeps it when you return to town.'); return null; }
    var supplied = hearthDevSupplies();
    var b = hearthAddChunk(kind, x, y);
    if (!b) { if (!supplied) forgeGive('coal', 1); return null; }
    b.devSupplied = supplied;
    saveNow('hearth-coal');
    return b;
  }
  function hearthStrike() { hearthSelectStriker(); return true; }
  function hearthClearAsh(kind) { if (kind === 'boiler') hearthRakeStart(); }
  function hearthRoomAction(action) {
    if (!bathMode || bathFading || gamePaused) return;
    if (action === 'poker') { bathDeskAction('poker'); return; }
    if (typeof bathSpecial !== 'undefined' && action !== 'pump' && action !== 'ash') bathSpecial = '';
    if (action === 'tools') {
      var open = hearthHand.tools || bathTool.mode;
      hearthHand.tools = !open; bathNoticeT = 0;
      bathToolReset(); hearthHand.mode = 'hand'; sfxPlay('ui-click'); return;
    }
    if (action === 'hose' || action === 'tool-spray') {
      var shower = action === 'tool-spray';
      if (bathTool.mode !== 'hose' || !!bathTool.shower === shower) bathToolSelect('hose');
      else sfxPlay('ui-click');
      bathTool.shower = shower;
      return;
    }
    if (action === 'fill') { hearthHand.tools = false; bathTapToggle(); return; }
    if (action === 'drop' || action === 'light') {
      bathToolReset(); hearthHand.tools = false; hearthHand.mode = 'hand'; bathNoticeT = 0;
      if (action === 'drop') hearthQuickFuel();
      else hearthQuickStrike();
      return;
    }
    if (action === 'close-tray') { hearthHand.rack = hearthHand.silos = false; bathNoticeT = 0;
    } else if (action === 'tool-valve' || action === 'tool-grip') {
      var tool = action === 'tool-grip' ? 'claw' : 'hose';
      if (bathTool.mode !== tool) bathToolSelect(tool);
      bathToolAction(action);
    } else if (action.indexOf('serve:') === 0) { bathServe(Number(action.slice(6)));
    } else if (action === 'kit') {
      if (!hearthDevSupplies()) return;
      hearthCancelDrag();
      var bed = hearthBeds.boiler;
      bed.chunks = bed.chunks.filter(function (b) { return !b.ash; });
      while (bed.chunks.length < 3) hearthLoadCoal('boiler', HEARTH_WIDTH / 2 - 40 + bed.chunks.length * 40, 160);
      for (var i = 0; i < bed.chunks.length; i++) hearthLightChunk(bed, bed.chunks[i]);
      bed.heat = 0.85; hearthMeasure(bed);
      bathHeat = 0.75; bathArmHeat();
      hearthSetView('bath');
      bathSetNotice('Test boiler warming. Use the hose to fill the tub.');
    } else if (action === 'guest') {
      if (!hearthDevSupplies()) return;
      if (bathGuests.length >= bathGuestCap) { bathSetNotice('Both guest places are occupied. Serve a visitor first.'); return; }
      var guest = bathSpawnGuest();
      if (!guest) { bathSetNotice('The visitor limit is full. Let a visitor leave first.'); return; }
      if (bathGuestAccept(guest)) skySlimes.splice(skySlimes.indexOf(guest), 1);
      hearthSetView('bath');
      bathSetNotice('A guest has arrived. Fill and warm the tub.');
    } else if (action.indexOf('fuel:') === 0) { hearthSelectMaterial(action.slice(5)); }
    else if (action === 'fuels') { bathNoticeT = 0; bathToolReset(); hearthHand.rack = !hearthHand.rack; hearthHand.silos = false; }
    else if (action === 'fuel-prev' || action === 'fuel-next') { hearthHand.rackPage = Math.max(0, Math.min(Math.ceil(HEARTH_MATERIAL_ORDER.length / 6) - 1, hearthHand.rackPage + (action === 'fuel-prev' ? -1 : 1))); }
    else if (action === 'hand') { hearthHand.tools = false; bathToolReset(); hearthHand.mode = 'hand'; hearthHand.rack = false; bathSetNotice('Pick up a piece to move it. Return cold, unused material outside the chamber.'); }
    else if (action === 'liquids') { bathNoticeT = 0; bathToolReset(); hearthHand.silos = !hearthHand.silos; hearthHand.rack = false; }
    else if (action==='hose-selected' || action.indexOf('liquid:') === 0) {
      var type=action==='hose-selected' ? bathSilos.selected : Number(action.slice(7));
      if (!hearthDevSupplies() && !bathLiquidCount(type)) {
        bathSetNotice(type===0 ? 'No water left. Buy more in Build → Stock.' :
          castNeedsBasin(type) ? 'Scoop '+liquidCatalog[type].name+' for the hose. Store it in a cast basin with an iron lining.' :
          'No '+liquidCatalog[type].name.toLowerCase()+' left. Collect some with the rig.'); return;
      }
      bathSiloSelectLiquid(type); hearthHand.silos=false;
      bathToolReset(); bathToolSelect('hose');
    } else if (action.length===6 && action.indexOf('silo-')===0) {
      if (bathSiloTank(Number(action.slice(5))).count && bathSiloSelect(Number(action.slice(5)))) {
        bathSetNotice('Selected '+liquidCatalog[bathSilos.selected].name.toLowerCase()+'. Tap its supply below to use the hose.');
      } else bathSetNotice('Empty tank. It takes water, brine or oil. Nectar and Lumen need a cast basin.');
    } else if (action==='silo-store') {
      var stored=bathSiloDepositRig();
      var held=siphon.tank[3] ? (siphon.tank[4]?'Nectar and Lumen':'Nectar') : siphon.tank[4]?'Lumen':'';
      bathSetNotice(held ? (stored ? bathLitresText(stored)+' stored. ' : '')+held+' stayed in the rig. Store in a cast basin with an iron lining.' :
        stored ? bathLitresText(stored)+' moved from the rig into storage.' :
        siphon.tank.some(Boolean) ? 'No compatible tank has room.' : 'The rig is already empty.');
      if (stored) { sfxPlay('water-fill', { gain: .35, rate: .94 }); saveNow('bath-store'); }
    } else if (action.indexOf('reclaim:')===0) {
      var type=Number(action.slice(8)), moved=bathSiloReclaim(type);
      if (!moved) { bathSetNotice('Make room in the rig to take your saved liquid.'); return; }
      bathSetNotice(bathLitresText(moved)+' of saved '+liquidCatalog[type].name+' moved to the rig. Store it in a cast basin.');
      sfxPlay('water-fill', { gain: .35, rate: 1.13 }); saveNow('bath-reclaim');
    } else if (action==='silo-take') {
      var moved=0, available=0;
      for (var i=0;i<BATH_SILO_COUNT;i++) if (bathSiloTank(i).type===bathSilos.selected) {
        available+=bathSiloTank(i).count; moved+=bathSiloWithdraw(i);
      }
      bathSetNotice(moved ? bathLitresText(moved)+' transferred to the rig.' :
        available ? 'The rig is full. Unload it to make room.' : 'No '+liquidCatalog[bathSilos.selected].name.toLowerCase()+' in the three tanks.');
      if (moved) { sfxPlay('water-fill', { gain: .35, rate: 1.13 }); saveNow('bath-withdraw'); }
    }
    else if (action === 'exit') { hearthCancelDrag(); bathExit(); }
    else if (action === 'bath' || action === 'boiler') hearthSetView(action);
    else if (action === 'coal') { hearthSelectMaterial('coal');
    } else if (action === 'pump') {
      hearthPump('boiler'); hearthToolPulse = 1;
      // Show every stroke, including taps after the inlet has filled.
      if (typeof hearthTending === 'function') {
        var bellows = hearthTending();
        bellows.fold = 0.86; bellows.rebound = 0;
      }
      sfxPlay('hearth-bellows', { gain: .44, rate: .94, pan: -.36 });
    }
    else if (action === 'strike') hearthStrike();
    else if (action === 'ash') { bathNoticeT = 0; hearthClearAsh('boiler'); }
    else if (action === 'water') hearthRoomAction('liquids');
    else if (hearthView === 'bath') bathToolAction(action);
  }
  function hearthRoomKey(e) {
    if (!bathMode || gamePaused) return false;
    if (e.metaKey || e.ctrlKey || e.altKey) return false;
    var k = e.key.toLowerCase();
    if (k === 'tab' || ((k === 'enter' || k === ' ') && e.target && e.target.tagName === 'BUTTON')) return false;
    if (k === 'v' && !e.repeat && !bathFading) { bathExit(); return true; }
    if (typeof bathDeskAction === 'function' && !e.repeat && !bathFading) {
      if (k === 'escape' && bathBusy()) { bathHandCancel(); return true; }
      if (k === 'escape' && (bathDesk || bathSpecial)) { bathDeskAction('close'); return true; }
      if (k === 'g' || k === 'j' || k === 'r' || k === 'd' || k === 'p') {
        bathDeskAction({g:'build', j:'guests', r:'brush', d:'paddle', p:'poker'}[k]); return true;
      }
      if (bathBusy() || bathDesk) return true;
      if (k === '1' || k === '2') bathSpecial = '';
    }
    if (k === 'escape') {
      if (hearthHand.tools || bathTool.mode || hearthDrag || hearthPress || hearthHand.pointer !== null || hearthHand.rack || hearthHand.silos || hearthHand.mode !== 'hand') { hearthCancelDrag(); hearthHand.tools = hearthHand.rack = hearthHand.silos = false; hearthHand.mode = 'hand'; bathToolReset(); keys['Escape'] = false; return true; }
      if (bathTap.left) { bathTapStop(); return true; }
      return false;
    }
    if (k === '`' || k === '~') {
      if (!e.repeat && !bathFading) {
        hearthCancelDrag(); setDevMode(!devMode);
        bathSetNotice(devMode ? 'Dev mode on. Rig maxed, all treatments and supplies available.' : 'Dev mode off. Using your stored supplies.');
      }
      return true;
    }
    if (e.repeat || bathFading || hearthPress || hearthDrag || hearthHand.pointer !== null || bathTool.pointer !== null) return true;
    if (hearthHand.rack || hearthHand.silos) return true;
    if (k === 'c') hearthRoomAction(e.shiftKey ? 'coal' : 'drop');
    else if (k === 'b') hearthRoomAction('pump');
    else if (k === 'f') hearthRoomAction(e.shiftKey ? 'strike' : 'light');
    else if (k === 'a') hearthRoomAction('ash');
    else if (k === 'e' || k === 'enter') {
      for (var i = 0; i < bathGuests.length; i++) if (bathGuests[i].st === 'wait') { bathServe(bathGuests[i].s.id); break; }
    } else if (k === 'w') hearthRoomAction(e.shiftKey ? 'water' : 'fill');
    else if (k === '1') bathToolSelect('claw');
    else if (k === '2') bathToolSelect('hose');
    else if (k === ' ') bathToolAction(bathTool.mode === 'claw' ? 'tool-grip' : 'tool-valve');
    return true;
  }

  // Hit boxes use CSS pixels; bodies keep chamber coordinates above the y=210 grate.
  // Navigation is mounted on the wall and consumes no band of the viewport.
  function hearthNavHeight() { return 0; }
  function hearthCSSPoint(e) {
    var r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) * canvas.width / dpr / r.width,
      y: (e.clientY - r.top) * canvas.height / dpr / r.height };
  }
  function hearthContains(r, x, y) { return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h; }
  function hearthCapture(e) { try { canvas.setPointerCapture(e.pointerId); } catch (ignore) {} }
  function hearthClearBoilerHover() {
    bathBoilerHover = false; hearthHand.visible = false;
    if (canvas && canvas.style) canvas.style.cursor = '';
  }
  function hearthBoilerHoverAt(p) {
    var r = bathMode && hearthView === 'bath' && !bathFading && !gamePaused &&
      typeof bathBoilerScreenRect === 'function' ? bathBoilerScreenRect() : null;
    bathBoilerHover = !!(r && hearthChamberContains((p.x - r.x) * HEARTH_WIDTH / r.w,
      HEARTH_TOP + (p.y - r.y) * HEARTH_HEIGHT / r.h, 0));
    canvas.style.cursor = bathBoilerHover ? hearthHand.mode === 'hand' ? 'grab' : 'crosshair' : '';
    return r;
  }
  function bathRoomCursor(p) {
    if (typeof bathBusy === 'function' && bathBusy()) return 'grabbing';
    if (hearthDrag || bathTool.pointer !== null || (hearthPress && hearthPress.dragging)) return 'grabbing';
    for (var i = 0; i < hearthButtons.length; i++) if (hearthContains(hearthButtons[i], p.x, p.y)) return 'pointer';
    if (hearthHand.rack || hearthHand.silos) return '';
    if (typeof bathBusy === 'function') {
      if (hearthTendAt(p)) return 'grab';
      if (bathSpecial) return 'crosshair';
      var wp = { x:cam.x + p.x/worldScale, y:cam.y + p.y/worldScale };
      if (!bathTool.mode && bathVentAt(wp)) return 'ew-resize';
      if (bathLoftHit(wp) || bathPlayDown(wp, null, true) || bathBellAt(wp)) return 'grab';
    }
    if (bathBoilerHover) return hearthHand.mode === 'hand' ? 'grab' : 'crosshair';
    if (bathTool.mode) return 'crosshair';
    if (bathGuestAt(cam.x + p.x/worldScale, cam.y + p.y/worldScale)) return 'grab';
    return '';
  }
  function hearthPointerDown(e) {
    if (!bathMode || bathFading || gamePaused) return false;
    if (hearthDrag || hearthPress || hearthHand.pointer !== null || bathTool.pointer !== null) return true;
    if (typeof bathBusy === 'function' && bathBusy()) return true;
    if (typeof bathDesk !== 'undefined' && bathDesk) {
      bathDeskAction('close');
      // A tap on the room dismisses the cabinet. The same gesture can
      // immediately pick up a guest or operate the equipment just installed.
      if (e.button > 0) return true;
    }
    if (e.button > 0 && typeof bathSpecial !== 'undefined') bathSpecial='';
    bathToolRememberInput(e);
    if (e.button > 0) { bathToolReset(); hearthHand.tools = false; hearthHand.mode = 'hand'; hearthHand.rack = hearthHand.silos = false; return true; }
    var p = hearthCSSPoint(e), L = hearthRoomLayout(), kind = 'boiler';
    hearthHand.x = p.x; hearthHand.y = p.y; hearthHand.visible = true;
    for (var i = hearthButtons.length - 1; i >= 0; i--) {
      var button = hearthButtons[i];
      if (!hearthContains(button, p.x, p.y)) continue;
      if (button.action === 'pump' && typeof bathHandDown === 'function' && bathHandDown(e, p, 'pump')) return true;
      hearthPress = { action: button.action, pointer: e.pointerId, rect: button,
        x: p.x, y: p.y, startX: p.x, startY: p.y, time: performance.now(),
        vx: 0, vy: 0, touch: bathToolTouchControls() };
      hearthCapture(e); return true;
    }
    if (hearthHand.rack || hearthHand.silos) { hearthHand.rack = hearthHand.silos = false; return true; }
    if (bathTool.mode && bathToolPointerDown(e)) return true;
    if (typeof bathHandDown === 'function' && bathHandDown(e,p,'')) return true;
    if (bathDirectGrab(e)) return true;
    var box = L.box;
    var chamberPoint = {x:(p.x-box.x)*HEARTH_WIDTH/box.w,y:HEARTH_TOP+(p.y-box.y)*HEARTH_HEIGHT/box.h};
    if (hearthHand.mode === 'striker' && hearthPlacementPointInside(chamberPoint)) {
      hearthHand.pointer = e.pointerId; hearthHand.downX = p.x; hearthHand.downY = p.y;
      hearthHand.stroke = 0; hearthCapture(e); return true;
    }
    if (hearthHand.mode === 'fuel' && hearthPlacementPointInside(hearthHandPoint(p,e.pointerType === 'touch' || e.pointerType === 'pen'))) {
      hearthPress = { action: 'place', pointer: e.pointerId, point: p, touch: e.pointerType === 'touch' || e.pointerType === 'pen' };
      hearthCapture(e); return true;
    }
    if (!hearthContains(L.station, p.x, p.y) && !hearthChamberContains((p.x - box.x) * HEARTH_WIDTH / box.w,
      HEARTH_TOP + (p.y - box.y) * HEARTH_HEIGHT / box.h, 0)) return bathToolPointerDown(e);
    var bed = hearthBeds[kind];
    var picked = null, best = 22;
    for (var n = bed.chunks.length - 1; n >= 0; n--) {
      var b = bed.chunks[n];
      if (hearthInside(b, chamberPoint.x, chamberPoint.y, 0)) { picked = b; break; }
      // A coal can shrink to only a few screen pixels. Honour a direct hit
      // before considering the closest piece in a finger-sized target.
      if (e.pointerType === 'touch' || e.pointerType === 'pen') {
        var distance = Math.hypot((b.x-chamberPoint.x)*box.w/HEARTH_WIDTH,
          (b.y-chamberPoint.y)*box.h/HEARTH_HEIGHT);
        if (distance < best) { picked = b; best = distance; }
      } else if (!picked && hearthInside(b, chamberPoint.x, chamberPoint.y, 3*HEARTH_WIDTH/box.w)) picked = b;
    }
    if (picked) {
      var b = picked;
      b.held = true;
      hearthDrag = { kind: kind, b: b, fresh: false, ox: b.x, oy: b.y, x: p.x, y: p.y,
        startX: p.x, startY: p.y, vx: 0, vy: 0, pointer: e.pointerId, time: performance.now() };
      hearthCapture(e); return true;
    }
    return true;
  }
  function hearthPointerMove(e) {
    bathToolRememberInput(e);
    var p = hearthCSSPoint(e);
    hearthHand.x = p.x; hearthHand.y = p.y; hearthHand.visible = true;
    if (hearthHand.pointer === e.pointerId) {
      var dx = p.x - hearthHand.downX, dy = p.y - hearthHand.downY, length = Math.hypot(dx, dy);
      if (length >= 10) {
        hearthCastSparks({ x: hearthHand.downX, y: hearthHand.downY }, dx, dy);
        hearthHand.stroke += length; hearthHand.downX = p.x; hearthHand.downY = p.y;
      }
      return true;
    }
    if (hearthPress && hearthPress.pointer === e.pointerId) {
      var pr = hearthPress;
      if (pr.action === 'drop' || pr.action === 'light') {
        var elapsed = performance.now(), seconds = Math.max(0.008, (elapsed - pr.time) / 1000);
        if (!pr.dragging && !hearthContains(pr.rect, p.x, p.y) && Math.hypot(p.x - pr.startX, p.y - pr.startY) > 9) {
          if (pr.action === 'drop' && !hearthMaterialCount(hearthHand.material)) {
            bathSetNotice(hearthEmptyNotice(hearthHand.material)); return true;
          }
          pr.dragging = true; bathToolReset(); bathNoticeT = 0;
          if (typeof bathSpecial !== 'undefined') bathSpecial = '';
          hearthHand.mode = pr.action === 'drop' ? 'fuel' : 'striker';
        }
        if (pr.dragging && pr.action === 'light') {
          if (Math.hypot(p.x - pr.x, p.y - pr.y) < 8) return true;
          if (hearthCastSparks(p, p.x - pr.x, p.y - pr.y)) pr.struck = true;
          hearthHand.stroke += Math.hypot(p.x - pr.x, p.y - pr.y);
        }
        pr.vx = (p.x - pr.x) / seconds; pr.vy = (p.y - pr.y) / seconds;
        pr.x = p.x; pr.y = p.y; pr.time = elapsed;
      }
      if (hearthPress.clickSlop) {
        hearthPress.moved = Math.max(hearthPress.moved,
          Math.hypot(p.x - hearthPress.startX, p.y - hearthPress.startY));
        hearthBoilerHoverAt(p);
        if (hearthPress.moved > hearthPress.clickSlop) hearthClearBoilerHover();
      }
      return true;
    }
    var d = hearthDrag;
    if (!d || d.pointer !== e.pointerId) {
      if (e.pointerType !== 'touch' && !bathPtrDown) hearthBoilerHoverAt(p);
      else hearthClearBoilerHover();
      return !!hearthPress;
    }
    var now = performance.now(), dt = Math.max(0.016, (now - d.time) / 1000);
    d.vx = Math.max(-450, Math.min(450, (p.x - d.x) / dt));
    d.vy = Math.max(-450, Math.min(450, (p.y - d.y) / dt));
    d.x = p.x; d.y = p.y; d.time = now;
    return true;
  }
  function hearthCancelDrag() {
    if (typeof bathHandCancel === 'function') bathHandCancel();
    if (typeof p3El !== 'undefined' && p3El.ventSlide) p3El.ventSlide.stopDrag();
    var d = hearthDrag;
    if (d) {
      if (d.fresh) { hearthRemoveChunk(d.kind, d.b.id); if (!d.b.devSupplied) forgeGive(d.b.material || 'coal', 1); }
      else { d.b.x = d.ox; d.b.y = d.oy; d.b.vx = 0; d.b.vy = 0; d.b.held = false; }
      hearthDrag = null;
    }
    if (hearthPress && hearthPress.dragging) hearthHand.mode = 'hand';
    hearthPress = null; hearthHand.pointer = null;
    hearthClearBoilerHover();
  }
  function hearthPointerUp(e) {
    if (!bathMode) return false;
    if (hearthHand.pointer === e.pointerId) { hearthHand.pointer = null; if (hearthHand.stroke < 10) bathSetNotice('Drag the steel across the flint to make sparks.'); return true; }
    if (hearthPress && hearthPress.pointer === e.pointerId) {
      var pr = hearthPress, p = hearthCSSPoint(e); hearthPress = null;
      if (pr.dragging) {
        if (!gamePaused && !bathFading && pr.action === 'drop' && !hearthContains(pr.rect, p.x, p.y)) {
          var decay = Math.exp(-Math.max(0, performance.now() - pr.time - 40) * 0.018);
          hearthPlaceSelected(p, pr.touch, {vx: pr.vx * decay, vy: pr.vy * decay});
        }
        if (!gamePaused && !bathFading && pr.action === 'light' && !pr.struck &&
            !hearthContains(pr.rect, p.x, p.y) && !hearthCastSparks(p, p.x-pr.startX, p.y-pr.startY) && !bathNoticeT)
          bathSetNotice('Drag the striker just above the fuel.');
        hearthHand.mode = 'hand'; hearthClearBoilerHover(); return true;
      }
      if (pr.action === 'place') {
        if (!gamePaused && !bathFading && hearthHand.mode === 'fuel') hearthPlaceSelected(p, pr.touch);
        return true;
      }
      var moved = pr.clickSlop ? Math.max(pr.moved, Math.hypot(p.x - pr.startX, p.y - pr.startY)) : 0;
      hearthClearBoilerHover();
      if ((!pr.clickSlop || moved <= pr.clickSlop) && hearthContains(pr.rect, p.x, p.y)) hearthRoomAction(pr.action);
      return true;
    }
    var d = hearthDrag;
    if (!d || d.pointer !== e.pointerId) return false;
    if (gamePaused || bathFading) { hearthCancelDrag(); return true; }
    var q = hearthCSSPoint(e), box = hearthRoomLayout().box;
    if (!d.fresh && Math.hypot(q.x-d.startX,q.y-d.startY) < 3) {
      hearthCancelDrag(); return true;
    }
    var tap = d.fresh && Math.hypot(q.x - d.startX, q.y - d.startY) < 10;
    if (tap || hearthChamberContains((q.x - box.x) * HEARTH_WIDTH / box.w,
      HEARTH_TOP + (q.y - box.y) * HEARTH_HEIGHT / box.h, 12 * HEARTH_WIDTH / box.w)) {
      var releaseAge = Math.max(0, (performance.now() - d.time) / 1000 - 0.04);
      var releaseVelocity = Math.exp(-releaseAge * 18);
      d.b.x = tap ? hearthDropX() : (q.x - box.x) * HEARTH_WIDTH / box.w;
      d.b.y = tap ? HEARTH_TOP + 24 : HEARTH_TOP + (q.y - box.y) * HEARTH_HEIGHT / box.h;
      d.b.vx = tap ? (Math.random() - 0.5) * 50 : d.vx * releaseVelocity * HEARTH_WIDTH / box.w * 0.45;
      d.b.vy = tap ? 0 : d.vy * releaseVelocity * HEARTH_HEIGHT / box.h * 0.45;
      d.b.spin = d.b.vx * 0.025; d.b.held = false;
      hearthContainBody(hearthBeds[d.kind], d.b); hearthDrag = null;
      sfxPlay('metal-latch', { gain: .14, rate: 1.22, pan: -.28 });
    } else if (d.fresh || ((d.b.fuel >= 0.999 || hearthMaterial(d.b.material).role === 'additive') && d.b.heat < 0.05 && !d.b.ash)) {
      hearthRemoveChunk(d.kind, d.b.id); if (!d.b.devSupplied) forgeGive(d.b.material || 'coal', 1); hearthDrag = null;
      if (!d.b.devSupplied) bathSetNotice(hearthMaterial(d.b.material).label + ' returned to the fuel rack.');
    } else {
      hearthCancelDrag();
      bathSetNotice('Only cold, unused pieces can go back in the rack.');
    }
    saveNow('hearth-place');
    return true;
  }

  function hearthText(c, text, x, y, size, color, align) {
    c.font = (size >= 14 ? 'bold ' : '') + size + 'px ' + UI_FONT;
    c.fillStyle = color || BLD.cream; c.textAlign = align || 'left'; c.textBaseline = 'middle';
    c.fillText(text, Math.round(x), Math.round(y));
  }
  function hearthPlate(c, r, bright) {
    c.fillStyle = BLD.outline; c.fillRect(r.x - 2, r.y - 2, r.w + 4, r.h + 4);
    c.fillStyle = bright ? UIMAT_PLATE_BASE : UIMAT_PLATE_SHADOW; c.fillRect(r.x, r.y, r.w, r.h);
    c.fillStyle = UIMAT_PLATE_HIGHLIGHT; c.fillRect(r.x, r.y, r.w, 2); c.fillRect(r.x, r.y, 2, r.h);
    c.fillStyle = BLD.metalDark; c.fillRect(r.x + r.w - 2, r.y + 2, 2, r.h - 2);
    for (var i = 0; i < 2; i++) {
      c.fillStyle = BLD.metalLight; c.fillRect(r.x + 6 + i * (r.w - 14), r.y + 6, 3, 2);
      c.fillStyle = BLD.metalDark; c.fillRect(r.x + 7 + i * (r.w - 14), r.y + 8, 3, 1);
    }
  }
  function hearthButton(c, r, label, action, ready) {
    hearthPlate(c, r, ready);
    if (ready) { c.fillStyle = BLD.goldDark; c.fillRect(r.x + 12, r.y + r.h - 3, r.w - 24, 2); }
    var lines = [label];
    var size = r.h >= 48 ? 13 : 11;
    c.font = size + 'px ' + UI_FONT;
    if (c.measureText(label).width > r.w - 12) {
      var split = label.lastIndexOf(' ', Math.ceil(label.length * 0.62));
      if (split > 0) lines = [label.slice(0, split), label.slice(split + 1)];
    }
    for (var l = 0; l < lines.length; l++) hearthText(c, lines[l], r.x + r.w / 2, r.y + r.h / 2 + (l - (lines.length - 1) / 2) * 16, size, ready ? BLD.cream : UIT_DIM, 'center');
    hearthButtons.push({ x: r.x, y: r.y, w: r.w, h: r.h, action: action });
  }
  function hearthDrawNav(c, view) {
    var L = hearthRoomLayout(), w = Math.min(339, Math.max(218, L.w * 0.276));
    // The native pause button occupies x=8..52. These individual wall plates
    // stay clear of it without laying an opaque strip over the bathhouse.
    bathControl(c, { x: devMode ? w - 76 : 61, y: 5, w: 77, h: 44 }, 'exit', 'Leave');

  }
  function hearthWrap(c, text, x, y, width, color, maxLines) {
    c.font = '12px ' + UI_FONT;
    var words = text.split(' '), line = '', row = 0;
    for (var i = 0; i < words.length; i++) {
      var next = line ? line + ' ' + words[i] : words[i];
      if (line && c.measureText(next).width > width) {
        hearthText(c, line, x, y + row * 18, 12, color); row++; line = words[i];
        if (row >= maxLines) return;
      } else line = next;
    }
    hearthText(c, line, x, y + row * 18, 12, color);
  }
