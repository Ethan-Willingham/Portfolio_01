  /* ---- Input ---- */
  function setupInput() {
    window.addEventListener('keydown', function (e) {
      if (mobileLandscapeBlocked) return;
      if (introPhase !== 'done') return;
      if (deathKeyDown(e)) return;
      if (lunarActive && !gamePaused && e.key !== 'Escape' && e.key !== '`' && e.key !== '~') {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (!e.repeat) {
          if (/^(Arrow(Up|Down|Left|Right)|[WwAaSsDd ])$/.test(e.key)) keys[e.key]=true;
          if (e.key==='u' || e.key==='U') lunarRequestReturn();
          if (e.key==='z' || e.key==='Z') toggleZoom();
          if (e.key==='h' || e.key==='H') lunar.hidden=!lunar.hidden;
        }
        e.preventDefault(); return;
      }
      if (typeof p3Key==='function' && p3Key(e)) return;
      // Native menu buttons and sliders own their keyboard input while paused.
      if (gamePaused && e.key !== 'Escape') return;
      if (!gamePaused && cargoManifestOpen) {
        cargoManifestInput(e);
        return;
      }
      if (!bathMode && !gamePaused && (e.key === 'p' || e.key === 'P')) {
        e.preventDefault();
        if(!e.repeat)p3Action('wash','key');
        return;
      }
      if (hearthRoomKey(e)) { e.preventDefault(); return; }
      if (bathMode && !gamePaused && e.key==='Escape') {
        e.preventDefault();keys.Escape=false;
        if(!e.repeat && !bathFading)bathExit();
        return;
      }
      if (siphonKey(e)) { e.preventDefault(); return; }
      if (!gamePaused && ledgerOpen) {
        e.preventDefault();
        if (!e.repeat) ledgerKeyDown(e.key);
        return;
      }
      if (!gamePaused && (e.key === 'i' || e.key === 'I')) {
        e.preventDefault();
        if (!e.repeat) cargoManifestToggle();
        return;
      }
      // Toggle once on keydown, even when a quick tap falls between frames.
      if ((e.key === '`' || e.key === '~') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        if (!e.repeat && !bathFading) {
          setDevMode(!devMode);
          showMsg(devMode ? 'Dev mode on. Rig maxed, all tools ready.' : 'Dev mode off. Regular rig restored.');
        }
        return;
      }
      keys[e.key] = true;
      if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight',' '].indexOf(e.key) !== -1) e.preventDefault();
      // Escape toggles the pause screen during normal play. If a shop/modal is
      // open, leave Escape to the game loop's shop-close handler (it polls keys[]);
      // only own Escape when nothing else does. !e.repeat so holding the key can't
      // flicker pause/resume. pauseGame/resumeGame are hoisted below in setupInput.
      if (e.key === 'Escape' && !e.repeat) {
        if (gamePaused) {
          keys['Escape'] = false;
          e.preventDefault();
          if (!pauseMenuBack()) resumeGame();
          return;
        }
        var shopUp = (UI_NEW && shopState !== 'closed') || shopOpen ||
                     (typeof bathMode !== 'undefined' && bathMode && !gamePaused);
        if (!shopUp) {
          keys['Escape'] = false;   // consumed here — don't double-handle in the loop
          if (gamePaused) resumeGame(); else pauseGame();
        }
      }
    });
    window.addEventListener('keyup', function (e) {
      keys[e.key] = false;
      if (e.key==='p' || e.key==='P') sluiceRelease('key');
      if (e.key==='Enter' || e.key===' ') sluiceRelease('gate-key');
      if (mobileLandscapeBlocked || introPhase !== 'done') return;
      // v11.10 — release [Q] fires the wheel's hovered slot
      if ((e.key === 'q' || e.key === 'Q') && itemWheel.open && itemWheel.pointerId === 'kb') {
        closeItemWheel(true);
      }
    });

    // ----- Bug fix: jetpack stuck on after clicking off the canvas -----
    // If the window/tab loses focus while a key is held, the OS never
    // delivers the corresponding `keyup` event, so the key entry stays
    // `true` forever and the rig keeps thrusting (or moving) on its own
    // until the player presses-and-releases that key again. Clear all
    // input state any time we lose focus or visibility — also drop any
    // touch-d-pad state for the same reason.
    function clearAllInput() {
      sluiceRelease();
      sluiceWheel=null;
      if (sluiceStationDOM) sluiceStationDOM.flow.stopDrag();
      releaseFieldTouch();
      p4Fan.touchArmed = false;
      devWaterStop();
      gmTuningButtonSync();
      for (var k in keys) keys[k] = false;
      player.thrusting = false;
      siphon.equipped = false; siphonStop();
      // Forget any in-flight multi-touch state too — otherwise the next
      // touch after returning to the tab might look like a continuation
      // of a touch the OS already cancelled, and the d-pad would lock on.
      shopDrag = null;
      ukPress = ukListDrag = null;
      nsDrag.active = false;
      bathToolCancel(); hearthCancelDrag(); bathPtrDown = false;
      if (itemWheel.open) closeItemWheel(false);
    }
    // Mobile play requires landscape, including iPadOS desktop-style agents.
    // Loading still warms the GPU behind the cover; ordinary simulation stops.
    var rotateScreen = document.getElementById('gm-rotate-screen');
    var orientationControls = ['game-canvas', 'game-death', 'game-pause', 'game-intro', 'gm-pause-btn', 'gm-perf-recorder', 'gm-perf-panel', 'gm-sluice-panel', 'hc-desk'];
    function syncMobileOrientation() {
      var blocked = isMobile && window.innerWidth <= window.innerHeight;
      if (rotateScreen) rotateScreen.hidden = !blocked;
      // A resize must not unfreeze controls behind the pause or loading sheet.
      if (window.SluiceLoading) window.SluiceLoading.syncInput();
      else for (var i = 0; i < orientationControls.length; i++) {
        var control = document.getElementById(orientationControls[i]);
        if (control) control.inert = blocked;
      }
      if (blocked === mobileLandscapeBlocked) return;
      mobileLandscapeBlocked = blocked;
      simDebt = 0;
      if (blocked) {
        surfaceSlimeGrabEnd(undefined, true);
        clearAllInput();
        gpReleaseAll();
        drillSfxActive = false; drillSfxMat = null;
        playPerfPause(true, 'rotate to landscape');
        if (introPhase === 'done' && gameRafId) {
          demoActivity.cancelFrame(gameRafId); gameRafId = 0;
        }
      } else if (!gamePaused) {
        playPerfPause(false);
        if (introPhase === 'done') {
          lastTime = performance.now();
          if (gameRafId) demoActivity.cancelFrame(gameRafId);
          gameRafId = demoActivity.requestFrame(loop);
        }
      }
      if (window.SluiceAudio) window.SluiceAudio.setPaused(blocked || gamePaused || introPhase !== 'done');
    }
    window.addEventListener('resize', syncMobileOrientation);
    window.addEventListener('orientationchange', syncMobileOrientation);
    window.addEventListener('pageshow', syncMobileOrientation);
    // A phone can blur for a system gesture without ever hiding the tab.
    // Release holds without depending on the OS to deliver touchend.
    if (isMobile) window.addEventListener('blur', function () {
      surfaceSlimeGrabEnd(undefined, true);
      clearAllInput(); gpReleaseAll();
    });
    if (window.visualViewport) window.visualViewport.addEventListener('resize', syncMobileOrientation);
    syncMobileOrientation();
    // The cover owns real touches. These guards also reject delayed events
    // delivered to the old canvas target during a rotation.
    function blockPortraitInput(e) {
      if (!mobileLandscapeBlocked) return;
      e.preventDefault(); e.stopImmediatePropagation();
    }
    ['pointerdown', 'pointermove', 'touchstart', 'touchmove', 'mousedown', 'mousemove', 'wheel'].forEach(function (type) {
      canvas.addEventListener(type, blockPortraitInput, { capture: true, passive: false });
    });
    // v17.82 — pause the game when the window loses focus (or the tab is
    // hidden). This is NOT just a state freeze: pauseGame cancels the pending
    // animation frame so the rAF loop stops scheduling entirely, which lets
    // the CPU/GPU drop to idle instead of redrawing the same frame ~120×/sec
    // forever. The loop is re-kicked (exactly once) by resumeGame.
    function pauseGame(reason) {
      if (p3Pane && typeof p3Close==='function') p3Close();
      surfaceSlimeGrabEnd(undefined, true);
      devWaterStop();
      if (PAUSE_DISABLED) return;   // ?nopause=1 harness lever (020)
      if (introPhase !== 'done') { gameLoadingPauseReason = reason || 'Paused'; clearAllInput(); return; }
      if (gamePaused) return;
      gamePaused = true;
      playPerfPause(true, reason);
      if (typeof SluiceAudio !== 'undefined' && SluiceAudio.setPaused) SluiceAudio.setPaused(true);
      drillSfxActive = false; drillSfxMat = null;
      bootPauseFired = true;   // a manual pause also satisfies the boot pause
      if (gameRafId) { demoActivity.cancelFrame(gameRafId); gameRafId = 0; }
      // Show the menu BEFORE clearing input so a hiccup in clearAllInput can
      // never leave the loop stopped with no visible way to resume.
      showPauseOverlay(reason);
      clearAllInput();
    }
    function resumeGame() {
      if (!gamePaused) return;
      gamePaused = false;
      gmTuningButtonSync();
      playPerfPause(mobileLandscapeBlocked, mobileLandscapeBlocked ? 'rotate to landscape' : undefined);
      if (typeof SluiceAudio !== 'undefined' && SluiceAudio.setPaused) SluiceAudio.setPaused(mobileLandscapeBlocked);
      var ov = document.getElementById('game-pause');
      if (ov) { ov.classList.remove('is-visible'); ov.setAttribute('aria-hidden', 'true'); }
      // Reset the clock so the long paused gap doesn't arrive as one giant dt
      // on the first resumed frame (loop clamps to 0.1s, but this is cleaner).
      lastTime = performance.now();
      if (gameRafId) demoActivity.cancelFrame(gameRafId);
      gameRafId = mobileLandscapeBlocked ? 0 : demoActivity.requestFrame(loop);
    }
    // Leaving the demo freezes scheduling independently of manual pause.
    demoActivity.onChange(function(active) {
      lastTime = performance.now(); simDebt = 0;
      if (!active) { surfaceSlimeGrabEnd(undefined, true); clearAllInput(); gpReleaseAll(); drillSfxActive = false; drillSfxMat = null; }
      if (window.SluiceAudio) window.SluiceAudio.setInactive(!active);
      playPerfPause(!active || gamePaused || mobileLandscapeBlocked, active ? undefined : 'demo inactive');
    });
    // Pause-menu buttons. Resume continues; Restart wipes the run then resumes
    // so the freshly-init'd world starts animating again.
    var _gmResumeBtn = document.getElementById('gm-resume-btn');
    if (_gmResumeBtn) _gmResumeBtn.addEventListener('click', function () { resumeGame(); });
    var _gmRestartBtn = document.getElementById('gm-restart-btn');
    if (_gmRestartBtn) _gmRestartBtn.addEventListener('click', function () {
      // This button lives on the explicit erase-save confirmation page.
      // Death and the R bailout still use the ordinary town respawn.
      if (!gamePaused || pauseMenuPage !== 'restart') return;
      queueSceneLoading('Seeding ore veins', function () {
        gameLoadingWorldDetail = 'Created a fresh mine';
        if (cargoManifestOpen) cargoManifestToggle();
        saveWipe();
        init();
        sluicePreviewStart();
        bombPracticeStart();
        castPracticeStart();
        carryYardStart();
        resumeGame();
      });
    });
    // Manual pause button at the top left.
    // stopPropagation so the press can't also register as a game click.
    var _gmPauseBtn = document.getElementById('gm-pause-btn');
    if (_gmPauseBtn) _gmPauseBtn.addEventListener('click', function (e) { e.stopPropagation(); pauseGame(); });

    // Touch
    canvas.addEventListener('touchstart', handleTouchStart, { passive: false });
    canvas.addEventListener('touchmove', handleTouchMove, { passive: false });
    canvas.addEventListener('touchend', handleTouchEnd, { passive: false });
    // An interruption releases held controls without confirming a tap.
    canvas.addEventListener('touchcancel', handleTouchEnd, { passive: false });

    // Mouse fallback for non-mobile
    canvas.addEventListener('mousedown', handleMouseDown);
    canvas.addEventListener('mousemove', handleMouseMove);
    canvas.addEventListener('mouseleave',function(){mouseCursor.face=null;carryHover=null;});
    // Keep the same grip when a drag crosses a HUD button or the edge of
    // the canvas. The window mouseup also releases a grip over a button.
    window.addEventListener('mousemove',function(e){
      if (e.target===canvas || (!carryGrip && !carryPending && !carryGhost)) return;
      var p=canvasPos(e.clientX,e.clientY);
      carryMove(Math.max(0,Math.min(viewW,p.x)),Math.max(0,Math.min(viewH,p.y)),'mouse');
    });
    canvas.addEventListener('mouseup', handleMouseUp);
    window.addEventListener('mouseup', function () { carryEnd('mouse',false); castRelease('mouse'); sluiceFieldEnd('mouse'); siphonPointerUp('mouse'); bombAimEnd('mouse', true); });
    canvas.addEventListener('contextmenu', function (e) { if (siphon.equipped || siphonTotal() || siphon.passenger) e.preventDefault(); });

    // The tongs and shop consume the wheel only while in use.
    canvas.addEventListener('wheel', function (e) {
      if (cargoManifestOpen) { e.preventDefault(); return; }
      if (carryGrip || carryGhost) {
        e.preventDefault();
        var turn=carryGrip||carryGhost;
        turn.angle+=Math.max(-.21,Math.min(.21,e.deltaY*(e.deltaMode?0.065:0.003)));
        return;
      }
      handleShopWheel(e);
    }, { passive: false });
  }

  function canvasPos(clientX, clientY) {
    var rect = canvas.getBoundingClientRect();
    return {
      x: clientX - rect.left,
      y: clientY - rect.top
    };
  }

  // Multi-touch tracking. We need to be able to:
  //  - hold the d-pad with one finger and tap a HUD button (or shop) with another
  //  - keep the d-pad responding to its OWN finger when other fingers move
  // To pull this off we remember which touch identifier is currently driving
  // the d-pad. dpad updates only respond to that specific touch.
  var dpadTouchId = null;

  // A thumb held on the glass can outlive the scene it started in. Drop
  // its ownership before opening a panel so late move/end events cannot
  // drive the miner, spray or confirm a door when play resumes.
  function releaseFieldTouch() {
    bombAim = null;
    dpadTouchId = null;
    dpad.left = dpad.right = dpad.up = dpad.down = false;
    shopTapCandidate = null;
    touch.active = false;
    castRelease();
    carryCancel();
    p3Jet.pointer = null;
    p4Fan.pointer = null;
    p4Fan.power = 0;
    if (typeof p3HeldButtons !== 'undefined') p3HeldButtons = {};
  }

  // v26.20 — a press that lands ON the shop building but INSIDE the d-pad zone
  // is ambiguous: a sustained HOLD means "drive/thrust" (must not open the
  // shop, per isInDpadZone), but a quick TAP means "enter the shop". We can
  // only tell the two apart on release, so a candidate press is parked here and
  // resolved in processPointerUp (short + low-movement release still on the
  // building => enter). This is what restores tap-to-enter on short landscape
  // phones where the whole building sits under the d-pad disc.
  var shopTapCandidate = null;

  function handleTouchStart(e) {
    e.preventDefault();
    for (var i = 0; i < e.changedTouches.length; i++) {
      var t = e.changedTouches[i];
      var p = canvasPos(t.clientX, t.clientY);
      processPointerDown(p.x, p.y, t.identifier);
    }
  }
  function handleTouchMove(e) {
    e.preventDefault();
    for (var i = 0; i < e.changedTouches.length; i++) {
      var t = e.changedTouches[i];
      var p = canvasPos(t.clientX, t.clientY);
      processPointerMove(p.x, p.y, t.identifier);
    }
  }
  function handleTouchEnd(e) {
    var cancelled = e.type === 'touchcancel';
    if (e.cancelable) e.preventDefault();
    for (var i = 0; i < e.changedTouches.length; i++) {
      var id = e.changedTouches[i].identifier;
      if (cancelled) {
        sluiceFieldEnd(id,true);
        if (ukPress && ukPress.pointer === id) ukPress = null;
        if (ukListDrag && ukListDrag.pointer === id) ukListDrag = null;
        if (shopDrag && shopDrag.id === id) shopDrag = null;
        if (nsDrag.id === id) nsDrag.active = false;
        if (shopTapCandidate && shopTapCandidate.id === id) shopTapCandidate = null;
        bombAimEnd(id, true);
        carryEnd(id,true);
        surfaceSlimeGrabEnd(id, true);
      }
      processPointerUp(id);
    }
    if (!e.touches.length) touch.active = false;
  }
  function handleMouseDown(e) {
    var p = canvasPos(e.clientX, e.clientY);
    if (e.button === 2 && !siphon.equipped && !siphonTotal() && !siphon.passenger) return;
    processPointerDown(p.x, p.y, 'mouse', e.button === 2);
  }
  function handleMouseMove(e) {
    if (cargoManifestOpen) return;
    var p = canvasPos(e.clientX, e.clientY);
    if (lunarActive) {
      canvas.style.cursor=lunarReturnHit(p.x,p.y)?'pointer':'';
      return;
    }
    mouseCursor.x = p.x; mouseCursor.y = p.y;
    // Pick a face only on a real pointer move. A moving camera shouldn't
    // identify every passing deposit under a parked mouse.
    var row=Math.floor((p.y/worldScale+cam.y)/TILE),col=Math.floor((p.x/worldScale+cam.x)/TILE);
    var face=mouseCursor.face;
    if(!face||row!==face.r||col!==face.c)mouseCursor.face={r:row,c:col,at:performance.now()};
    if (castRig.armed && castRig.pointer === null) castAim(p.x,p.y);
    siphonPointerMove(p.x, p.y, 'mouse');
    if (ledgerOpen) { canvas.style.cursor = ''; ledgerPointerMove(p.x, p.y); return; }
    canvas.style.cursor = bathMode ? bathRoomCursor(p) : castRig.armed ? 'crosshair' :
      (!p3Jet.armed && !siphon.equipped && !itemWheel.open && bombUnderPointer(p.x, p.y) ? 'pointer' : '');
    if (!bathMode && sluiceStationCanOpen()) {
      var wx=p.x/worldScale+cam.x, wy=p.y/worldScale+cam.y;
      if (sluiceWheelHit(wx,wy)) canvas.style.cursor='ns-resize';
      else if (isPointOnSluice(wx,wy)) canvas.style.cursor='pointer';
    }
    if (itemWheel.open && itemWheel.pointerId === 'mouse') {
      updateItemWheelHover(p.x, p.y);
    }
    if (UI_NEW && shopState !== 'closed') updateShopHover(p.x, p.y);
    if (carryPoint(p.x,p.y,false)) canvas.style.cursor=carryGhost?'crosshair':'grab';
    if (carryGrip || carryPending) canvas.style.cursor='grabbing';
    if (!touch.active && !carryGrip && !carryPending && !carryGhost) return;
    processPointerMove(p.x, p.y, 'mouse');
  }
  function handleMouseUp() { processPointerUp('mouse'); }

  function processPointerDown(x, y, id, right) {
    if (introPhase !== 'done' || cargoManifestOpen || p3Pane || bathFading) return;
    if (gamePaused || mobileLandscapeBlocked) return;
    if (UI_NEW && gameOver) return;
    if (bathMode) return; // The room owns pointer input, including right clicks.
    if (lunarActive) {
      if (!right && lunarReturnHit(x,y)) lunarRequestReturn();
      else if (!right && dpadTouchId===null && isInDpadZone(x,y)) { dpadTouchId=id; updateDpad(x,y); }
      return;
    }
    // Right click is a location-independent dump, including over buildings.
    if (right) { siphonPointerDown(x, y, id, true); return; }
    if (ledgerOpen) { ledgerPointerDown(x, y); return; }
    touch.active = true;
    touch.x = x;
    touch.y = y;
    touch.startX = x;
    touch.startY = y;

    // The shop paints over the canvas ITEMS key. A touch in that corner
    // belongs to the shop even when the key would be underneath it.
    if (UI_NEW && shopState !== 'closed') {
      handleShopInteriorPointerDown(x, y, id);
      return;
    }
    if (shopOpen) {
      handleShopPointerDown(x, y, id);
      return;
    }

    // v11.56 — Item wheel: click-toggle, not hold-release. While the wheel
    // is open a tap resolves at once — on a wedge it fires that item, on
    // the ITEMS button or empty space it just dismisses. While closed, a
    // tap on the ITEMS button opens the wheel (and it stays open).
    if (UI_NEW && itemWheel.open) {
      if (pointInItemWheelButton(x, y)) {
        closeItemWheel(false);
      } else {
        updateItemWheelHover(x, y);
        closeItemWheel(itemWheel.hover >= 0);
      }
      return;
    }
    if (UI_NEW && isMobile && pointInItemWheelButton(x, y)) {
      openItemWheel(id);
      return;
    }

    // Zoom toggle button (top-right HUD) takes precedence over everything
    // else so tapping it doesn't accidentally open the shop or activate
    // the d-pad.
    var zb = drawHUD._zoomBtn;
    if (zb && x >= zb.x && x <= zb.x + zb.w && y >= zb.y && y <= zb.y + zb.h) {
      toggleZoom();
      return;
    }
    // Teleporter button (just left of zoom)
    var tb = drawHUD._teleBtn;
    if (tb && tb.w > 0 && x >= tb.x && x <= tb.x + tb.w && y >= tb.y && y <= tb.y + tb.h) {
      activateTeleporter();
      return;
    }
    // Balloon button (left of teleporter)
    var bb = drawHUD._balloonBtn;
    if (bb && bb.w > 0 && x >= bb.x && x <= bb.x + bb.w && y >= bb.y && y <= bb.y + bb.h) {
      activateRoverDrop();
      return;
    }
    // Small bomb chip
    var sb = drawHUD._bombSmallBtn;
    if (sb && sb.w > 0 && x >= sb.x && x <= sb.x + sb.w && y >= sb.y && y <= sb.y + sb.h) {
      activateBomb('small');
      return;
    }
    // Large bomb chip
    var lb = drawHUD._bombLargeBtn;
    if (lb && lb.w > 0 && x >= lb.x && x <= lb.x + lb.w && y >= lb.y && y <= lb.y + lb.h) {
      activateBomb('large');
      return;
    }

    if (!right && carryDown(x,y,id))return;
    if (castRig.armed && siphonAvailable() && !isInDpadZone(x,y)) {
      if (castRig.pointer === null) { castAim(x,y); castRig.pointer=id; }
      return;
    }
    if (p4Fan.touchArmed && siphonAvailable() && !isInDpadZone(x,y)) {
      if (p4Fan.pointer === null) {
        p4Fan.pointer = id;
        p4Fan.aimX = x; p4Fan.aimY = y;
      }
      return;
    }
    if (!right && p3Jet.armed && siphonAvailable() && !isInDpadZone(x, y) && y < screenH * worldScale) {
      if (p3Jet.pointer !== null) return;
      p3Jet.x=x; p3Jet.y=y; p3Jet.pointer=id;
      if (!siphonTotal()) showMsg(!upgrades.scoopLevel ? siphonShopHint() :
        isMobile ? 'Tap Scoop and drive over water or snow.' : 'Empty nozzle. Press F and drive over water or snow.');
      return;
    }
    if (!siphon.equipped && !isInDpadZone(x, y) && !gameWon && !keys.Shift && bombAimStart(x, y, id)) return;
    // Visible soft residents own a direct grab ahead of the building behind
    // them. HUD, menus, the liquid tool and the mobile d-pad keep priority.
    if (!right && !siphon.equipped && !isInDpadZone(x, y) && y < screenH * worldScale &&
        surfaceSlimeGrabStart(x / worldScale + cam.x, y / worldScale + cam.y, id)) return;

    // The whole shop is a tap target once the rig is parked in front.
    if (UI_NEW && shopState === 'closed' && !gameOver && !gameWon &&
        !isInDpadZone(x, y)) {
      var wx = x / worldScale + cam.x;
      var wy = y / worldScale + cam.y;
      if (isPointOnShop(wx, wy) && atStoreCounter()) { enterShopFloor(); return; }
      if (isPointOnSluice(wx, wy)) {
        if (!sluiceWheelStart(wx,wy,id,y)) p3Action('wash','field:'+id);
        return;
      }
      // v26.31 — the banya tower enters the same way (072-bath.js owns the
      // hit test + fade; inert unless ENABLE_BATH).
      if (typeof isPointOnBathSilos === 'function' && isPointOnBathSilos(wx, wy)) {
        if (bathEnter()) hearthHand.silos = true; return;
      }
      if (typeof isPointOnBanya === 'function' && isPointOnBanya(wx, wy)) {
        bathEnter(); return;
      }
    }

    // Equipment buttons and buildings keep priority over world aiming.
    if (siphonPointerDown(x, y, id, right)) { touch.active = false; return; }

    // Anything else inside the d-pad zone becomes a d-pad touch. We
    // remember the touch identifier so subsequent touchmove/touchend
    // events for OTHER fingers (e.g. tapping a HUD chip) don't clobber
    // the d-pad state.
    // v25.33 — one mobile control: the full d-pad wheel drives ground AND
    // flight. The old split flight pad (rotate L/R bottom-left + thrust
    // bottom-right) is retired. The wheel's up = thrust, left/right = rotate,
    // and a diagonal (up + L/R) thrusts and rotates at once. It always fed the
    // same moveU/moveL/moveR as the pad (see 080), so flight feel is unchanged.
    if (isInDpadZone(x, y)) {
      if (dpadTouchId !== null) return;
      // v26.20 — if this press also lands on the shop building, remember it as a
      // tap candidate. We still claim it as a d-pad touch below (so a HOLD drives
      // immediately and feels identical), but processPointerUp will re-interpret
      // a quick, low-movement release as "enter the shop" instead. This is the
      // only shop-entry path on a short landscape phone, where the building sits
      // entirely under the d-pad and the press-down path (above) is suppressed.
      if (UI_NEW && shopState === 'closed' && atStoreCounter()) {
        var swx = x / worldScale + cam.x, swy = y / worldScale + cam.y;
        // Prefer a steering tap if there is a clear, thumb-sized patch
        // of shop to its left. Only use the fallback for a covered door.
        var shopLeft = (nearestTownStationCol() * TILE + TILE / 2 - SHOP_HALF_W - cam.x) * worldScale;
        if (shopLeft > DPAD_CX - DPAD_SIZE * .91 - 44 && isPointOnShop(swx, swy)) {
          shopTapCandidate = { id: id, x: x, y: y, t: performance.now() };
        }
      }
      dpadTouchId = id;
      updateDpad(x, y);
    }
  }

  // Shop geometry is shared by the street, door lighting and entry checks.
  var SHOP_HALF_W = 66, SHOP_HEIGHT = 112, SHOP_AWNING = 60;
  var SHOP_DOOR_W = 32, SHOP_DOOR_H = 38, SHOP_SILL = 8;
  var PUMP_CANOPY = 78;

  function isPointOnShop(wx, wy) {
    var cx = nearestTownStationCol() * TILE + TILE / 2;
    var height = DECK_ROW * TILE - wy;
    return height >= 0 && height <= SHOP_HEIGHT + 4 && Math.abs(wx - cx) <= SHOP_HALF_W + 6;
  }

  function isInDpadZone(x, y) {
    // Single dpad anchored to the bottom-right corner (see resize() for the
    // DPAD_CX/DPAD_CY definitions). Returning true here suppresses the
    // shop-tap-DOWN fallback so players can HOLD the d-pad while parked next to
    // the building without the shop opening underneath. (A quick TAP on the
    // building is still honored on release via shopTapCandidate, so this only
    // gates the press-down path.)
    //
    // The d-pad is drawn (140) and driven (updateDpad) ONLY on mobile, so on
    // desktop there is nothing to hold: suppressing a real mouse click there
    // just ate legitimate shop clicks. v26.20 — bail on desktop.
    if (!isMobile) return false;
    // Hit the edge of the painted bezel, not just the arrow segments.
    var lDx = x - DPAD_CX, lDy = y - DPAD_CY;
    var r = DPAD_SIZE * 0.91;
    return (lDx * lDx + lDy * lDy) < r * r;
  }

  function processPointerMove(x, y, id) {
    if (sluiceWheel && sluiceWheel.id===id) {sluiceWheelMove(y);return;}
    if (cargoManifestOpen || p3Pane || bathFading || gamePaused || mobileLandscapeBlocked) return;
    if (lunarActive) { if (id===dpadTouchId) updateDpad(x,y); return; }
    if (carryMove(x,y,id))return;
    if (bombAimMove(x, y, id)) return;
    if (id === castRig.pointer) { castAim(x,y); return; }
    if (id === p4Fan.pointer) {
      p4Fan.aimX = x; p4Fan.aimY = y;
      return;
    }
    if (p3Jet.armed && (id === 'mouse' || id === p3Jet.pointer)) {
      p3Jet.x=x;p3Jet.y=y;
      if(id===p3Jet.pointer)return;
    }
    if (surfaceSlimeGrabMove(x / worldScale + cam.x, y / worldScale + cam.y, id)) return;
    if (siphonPointerMove(x, y, id)) return;
    if (ledgerOpen) { ledgerPointerMove(x, y); return; }
    touch.x = x;
    touch.y = y;
    // v26.20 — a drag past a small threshold means this press became a
    // drive/aim gesture, not a tap-to-enter; drop the shop-tap candidate.
    if (shopTapCandidate && id === shopTapCandidate.id) {
      var tdx = x - shopTapCandidate.x, tdy = y - shopTapCandidate.y;
      if (tdx * tdx + tdy * tdy > 14 * 14) shopTapCandidate = null;
    }
    if (itemWheel.open && id === itemWheel.pointerId) {
      updateItemWheelHover(x, y);
      return;
    }
    if (UI_NEW && USE_NEW_SHOP_UI && shopState !== 'closed') {
      newShopPointerMove(x, y);
      newShopPointerDrag(x, y, id);
      return;
    }
    if (shopOpen) {
      handleShopPointerMove(x, y, id);
      return;
    }
    // Only the d-pad's "owning" touch can drive the d-pad. Other fingers
    // moving around (e.g. while a HUD chip is being held) won't disturb it.
    // For mouse, dpadTouchId === 'mouse' once a mouse-drag began inside
    // the d-pad; that's still the owning pointer.
    if (id !== undefined && id === dpadTouchId) {
      updateDpad(x, y);
    }
  }
  function processPointerUp(id) {
    if (carryEnd(id,false)) {touch.active=false;canvas.style.cursor='';return;}
    castRelease(id);
    sluiceFieldEnd(id);
    // Release the owning thumb even when a second finger opened a panel.
    if (id === undefined || id === dpadTouchId) {
      dpadTouchId = null;
      dpad.left = dpad.right = dpad.up = dpad.down = false;
    }
    bombAimEnd(id, false);
    if (id === p4Fan.pointer) p4Fan.pointer = null;
    if (id === p3Jet.pointer) p3Jet.pointer=null;
    if (lunarActive) return;
    surfaceSlimeGrabEnd(id, false);
    siphonPointerUp(id);
    if (cargoManifestOpen) { touch.active = false; return; }
    if (ledgerOpen) { touch.active = false; return; }
    // The item wheel is fully click-driven (handled on pointer-down), so
    // pointer-up no longer commits or closes it.
    if (UI_NEW && USE_NEW_SHOP_UI && shopState !== 'closed') {
      newShopPointerUp(id);
      return;
    }
    if (shopOpen) {
      handleShopPointerUp(id);
      return;
    }
    // v26.20 — resolve a shop-tap candidate: a quick, low-movement release still
    // on the building enters the shop even though the press began inside the
    // d-pad zone. A sustained HOLD blows the time budget (or a drag blows the
    // move budget, see processPointerMove) and never reaches here, so the d-pad
    // hold-to-drive gesture stays suppressed exactly as before. Runs AFTER the
    // d-pad clear above so driving stops before the shop opens.
    if (shopTapCandidate && shopTapCandidate.id === id) {
      var held = performance.now() - shopTapCandidate.t;
      if (held <= 350 && UI_NEW && shopState === 'closed' && !gameOver && !gameWon) {
        var cwx = shopTapCandidate.x / worldScale + cam.x;
        var cwy = shopTapCandidate.y / worldScale + cam.y;
        if (isPointOnShop(cwx, cwy)) enterShopFloor();
      }
      shopTapCandidate = null;
    }
    // handleTouchEnd clears the flag after the final contact lifts.
    if (id === 'mouse' || id === undefined) touch.active = false;
  }

  function updateDpad(x, y) {
    dpad.left = dpad.right = dpad.up = dpad.down = false;
    if (!isMobile) return;
    // Single dpad anchored to the bottom-right corner. Detection is
    // ANGLE-based: each cardinal owns a wide 70°-wide arc, and only a
    // narrow band straddling each 45° corner lights BOTH adjacent
    // cardinals. This keeps deliberate diagonals (jetpack up+strafe)
    // available while making a normal cardinal press very hard to
    // contaminate with its neighbour. The old axis-deadzone scheme left
    // the pure-cardinal zone only ~25° wide near the ring's outer edge,
    // so a slightly-off press flipped on an adjacent arrow constantly.
    var dx = x - DPAD_CX;
    var dy = y - DPAD_CY;
    var R = DPAD_SIZE * 0.85;
    var dist = Math.sqrt(dx * dx + dy * dy);
    // Once acquired, follow the thumb past the bezel. Releasing or
    // centering it stops motion. A sliding thumb no longer cuts thrust.

    // Centre-hub deadzone — stops "phantom" inputs when the finger hovers
    // over the hub. Scales with the d-pad.
    if (dist < R * 0.22) return;

    // A cardinal is active when the touch angle is within (45° + DIAG_HALF)
    // of that cardinal's axis. Adjacent cardinals therefore both fire only
    // inside a 2*DIAG_HALF band centred on each diagonal.
    var ang = Math.atan2(dy, dx);    // 0 = right, +PI/2 = down (screen coords)
    var DIAG_HALF = Math.PI / 18;    // 10° — half-width of each diagonal band
    var reach = Math.PI / 4 + DIAG_HALF;
    function axisGap(axis) {
      var g = Math.abs(ang - axis);
      return g > Math.PI ? Math.PI * 2 - g : g;
    }
    if (axisGap(0)            < reach) dpad.right = true;
    if (axisGap(Math.PI)      < reach) dpad.left  = true;
    if (axisGap(Math.PI / 2)  < reach) dpad.down  = true;
    if (axisGap(-Math.PI / 2) < reach) dpad.up    = true;
  }

  function playerNearSurface() {
    return player.y < SKY_ROWS * TILE + TILE * 2;
  }

  // The shop building sits on the surface foundation to the left of center.
  // Player must be standing on the foundation and roughly under/next to it.
  // Station center column is two tiles left of the foundation center.
  // Town-1 compound anchor (fireplace, pump pad, chimney cap stay at home).
  // Shop ENTRY is per-town via nearestTownStationCol() so the store opens in
  // whichever town you stand in; the Board already prices that town.
  function stationCenterCol() { return DECK_CENTER_COL - 2; }

  // v11.37 — Door rect for the Earth station shop. Coords match the
  // drawDoubleDoor() call inside drawStation().
  function getShopDoorRect() {
    var cx = nearestTownStationCol() * TILE + TILE / 2;
    var groundY = DECK_ROW * TILE;
    return { x: cx - SHOP_DOOR_W / 2, y: groundY - SHOP_SILL - SHOP_DOOR_H, w: SHOP_DOOR_W, h: SHOP_DOOR_H };
  }
  // True if the player rig is anywhere near the door — used to animate
  // the door open/close. Generous range so the door starts opening while
  // the player is still approaching.
  function playerNearShopDoor() {
    var d = getShopDoorRect();
    var pcx = player.x + PLAYER_W / 2;
    var pcy = player.y + PLAYER_H / 2;
    var dcx = d.x + d.w / 2;
    var dcy = d.y + d.h / 2;
    return Math.abs(pcx - dcx) < TILE * 4 && Math.abs(pcy - dcy) < TILE * 4;
  }
  // Grounded on the deck, with the rig's center inside the shop footprint.
  function playerInShopEntryArea() {
    var deckTopY = DECK_ROW * TILE;
    var stationCx = nearestTownStationCol() * TILE + TILE / 2;
    var pbot = player.y + PLAYER_H;
    if ((Math.abs(pbot - deckTopY) > 2 && !(player.softLoad && onTownRoad())) || Math.abs(player.x + PLAYER_W / 2 - stationCx) > SHOP_HALF_W) return false;
    if (player.onGround) return true;
    // On the first short frame after a menu closes, gravity can settle
    // the tracks into the deck's last pixel before solidAt reports a hit.
    return !!player._groundWas && !player.thrusting && player.vy > 0 &&
      pbot >= deckTopY && pbot < deckTopY + 1 && playerHasFootSupport(player.x, player.y);
  }

  function enterShopFloor() {
    if (shopState==='closed' && !p3Pane) storeVisit();
  }

  // Drive-through pump pad: a strip of the foundation to the right of the shop.
  function pumpPadRect() {
    // Anchored 8 tiles right of deck center: this puts the gas-station's
    // left edge 216 px right of the station's right edge, which is the
    // minimum that seats the open-air fireplace between station and depot
    // with the full 64 px clearance on each side per BUILDING_STYLE §15.
    // (Was 7 tiles when the slot held the narrow windsock tower.)
    var startX = (DECK_CENTER_COL + 8) * TILE;
    return { x: startX, y: DECK_ROW * TILE - 6, w: TILE * 2, h: 6 };
  }
  function playerOnPumpPad() {
    var pcx = player.x + PLAYER_W / 2;
    if (!player.onGround) return false;
    var pad = pumpPadRect();
    if (pcx >= pad.x && pcx <= pad.x + pad.w &&
        onTownRoad()) {
      return true;
    }
    return false;
  }
