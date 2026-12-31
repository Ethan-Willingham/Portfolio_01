  /* ---- Ceiling tools: one captured pointer, a travelling hoist, real water ---- */
  var bathTool = { mode: '', x: 0, y: 0, tx: 0, ty: 0, vx: 0, vy: 0,
    railX: 0, tilt: 0, tiltV: 0, jaw: 1, pointer: null, held: null,
    valve: false, spraying: false, touchInput: null, flow: 0, output: 0, bank: 0,
    shower: false, rope: [], grab: false, grabT: 0, pick: null, carry: null, place: 0, dragged: false, lifted: false };

  // This metered valve and the hand hose draw from the same stored particles.
  // A pending fill holds no inventory. Closing the valve only cuts the flow.
  var bathTap = { left: 0, bank: 0, flow: 0, blocked: 0, settle: 0 };
  var BATH_FILL = 7000;

  // The tap, bucket, overhead hose and two raised pools can all pour at
  // once. Combine accepted streams into one voice instead of letting the
  // last spout in the update order take over the whole room.
  var bathStream = { energy: 0, rate: 0, cutoff: 0, x: 0, playing: false };
  function bathStreamAdd(level, rate, cutoff, x) {
    var weight = level * level;
    bathStream.energy += weight;
    bathStream.rate += weight * rate;
    bathStream.cutoff += weight * cutoff;
    bathStream.x += weight * x;
  }
  function bathStreamMix() {
    var s = bathStream;
    if (bathMode && !bathFading && s.energy > 0 && typeof sfxLoop === 'function') {
      sfxLoop('water-pour', { gain: Math.min(.58, Math.sqrt(s.energy)),
        pitch: s.rate / s.energy, filter: s.cutoff / s.energy, pan: .68 * sfxPanAt(s.x / s.energy), ramp: .085 });
      s.playing = true;
    } else if (s.playing) {
      if (typeof sfxStopLoop === 'function') sfxStopLoop('water-pour', 105);
      s.playing = false;
    }
    s.energy = s.rate = s.cutoff = s.x = 0;
  }
  function bathTapPoint() {
    var F = BATH_FLOORS[0];
    return { x: (F.tubs[0][0] + 4) * TILE, y: (F.fr - 2.5) * TILE };
  }
  function bathTapReset() {
    bathTapStop(); bathTap.flow = bathTap.settle = 0;
  }
  function bathTapStop() {
    bathTap.left = bathTap.bank = bathTap.blocked = 0;
  }
  function bathTapToggle() {
    if (bathTap.left) { bathTapStop(); sfxPlay('metal-latch', { gain: .26, rate: .94 }); saveNow('bath-stop'); return; }
    if (!bathWaterCount()) { bathSetNotice('Refill under Build → Stock or scoop spring water outside with F.'); return; }
    if (bathTap.settle > 0) return;
    bathToolReset(); hearthHand.mode = 'hand'; bathNoticeT = 0;
    bathWater = bathBasinCount();
    bathTap.left = Math.min(bathWaterCount(), bathWater < BATH_FILL - 100 ? BATH_FILL - bathWater : 1000);
    sfxPlay('metal-latch', { gain: .29, rate: 1.14 });
  }
  function bathTapTick(dt) {
    var tap = bathTap;
    tap.settle = Math.max(0, tap.settle - dt);
    tap.flow += ((tap.left ? 1 : 0) - tap.flow) * (1 - Math.exp(-dt * 13));
    if (tap.left) {
      var outlet = bathTapPoint();
      tap.bank += dt * 3300 * tap.flow;
      var wanted = Math.min(tap.left, Math.floor(tap.bank));
      tap.bank -= Math.floor(tap.bank);
      if (wanted) {
        var count = bathSiloEmit(0, wanted, outlet.x, outlet.y, 175 * tap.flow, 205 + 100 * tap.flow);
        tap.left -= count;
        tap.blocked = count ? 0 : tap.blocked + dt;
        if (count) tap.settle = 0.65;
        if (!tap.left || !bathWaterCount() || tap.blocked > 0.55) {
          if (tap.blocked > 0.55) bathSetNotice('The tap is blocked. Clear the spout and try again.');
          bathTapStop(); saveNow('bath-fill');
        }
        if (count) bathStreamAdd(.45 * tap.flow, .82 + .15 * tap.flow, 2000 + 1400 * tap.flow, outlet.x);
      }
    }
  }

  function bathToolBounds() {
    var F = BATH_FLOORS[0], c = bathTubCurve(F, F.tubs[0]);
    var top = c.y0 - 182;
    // Extra wall visible on a tall screen is still above this room's physical
    // ceiling. Keep pours out of the hidden, locked tubs on the older floors.
    if (typeof cam !== 'undefined' && bathMode && worldScale > 0)
      top = Math.max(top, cam.y + (hearthRoomLayout().scene.y + 28) / worldScale);
    return { left: (F.c0 + 0.5) * TILE, right: c.x1 + 48, top: top,
      bottom: c.y0 + c.D - 24, curve: c, floor: F.fr * TILE };
  }
  function bathToolRelease(quiet) {
    var t = bathTool;
    if (t.held) {
      if (quiet) { t.held.s.vx = 0; t.held.s.vy = 0; }
      // A gentle drop counts too. Keep enough time for the board to
      // compress and rebound before the guest reaches the water.
      else t.held.playTime = 3;
      t.held = null;
      if (!quiet) sfxPlay('metal-latch', { gain: .19, rate: 1.24 });
    }
    t.grab = false; t.grabT = 0; t.place = 0; t.pick = null; t.carry = null; t.dragged = false; t.lifted = false;
  }
  function bathToolCancel() {
    if (typeof bathHandCancel === 'function') bathHandCancel();
    var t = bathTool, id = t.pointer;
    t.pointer = null; t.valve = false; t.spraying = false; t.flow = 0; t.output = 0; t.bank = 0;
    t.tx = t.x; t.ty = t.y; t.vx = t.vy = 0;
    if (t.mode === 'hand' || t.mode === 'stir') t.mode = '';
    bathToolRelease(true);
    if (id !== null) try { canvas.releasePointerCapture(id); } catch (ignore) {}
  }
  function bathToolReset() {
    bathToolCancel(); bathTool.mode = ''; bathTool.rope = [];
  }
  function bathToolSelect(mode) {
    if (!bathMode || hearthView !== 'bath' || bathFading || gamePaused) return;
    var t = bathTool, next = t.mode === mode ? '' : mode;
    bathToolReset(); bathPtrDown = false; hearthClearBoilerHover();
    if (next === 'hose') bathTapStop();
    t.mode = next; hearthHand.mode = 'hand'; hearthHand.rack = false;
    if (next === 'hose' && bathPour > 0) { bathSiloQueue(0, bathPour, 20); bathPour = 0; }
    bathScrollT = 1e9; bathCamY = -1;
    var b = bathToolBounds();
    t.x = t.tx = (b.curve.x0 + b.curve.x1) / 2;
    t.y = t.ty = b.curve.y0 - 64; t.railX = t.x;
    t.tilt = t.tiltV = 0; t.jaw = 1;
    bathNoticeT = 0;
    sfxPlay('ui-click');
  }
  function bathToolAction(action) {
    if (action === 'claw' || action === 'hose') bathToolSelect(action);
    else if (action === 'tool-grip' && bathTool.mode === 'claw') {
      if (bathTool.held) { bathToolRelease(false); saveNow('bath-drop'); }
      else { bathTool.grab = true; bathTool.grabT = 0.65; sfxPlay('ui-click'); }
    }
    else if (action === 'tool-valve' && bathTool.mode === 'hose') { bathTool.valve = !bathTool.valve; sfxPlay('metal-latch', { gain: .19, rate: 1.08 }); }
    else if (action === 'tool-spray' && bathTool.mode === 'hose') { bathTool.shower = !bathTool.shower; sfxPlay('ui-click'); }
  }
  function bathClawTransfer(t, x, y) {
    // A tap asks for placement. Keep the jaws shut while braking, otherwise
    // a long crossing launches the passenger at the full speed of the hoist.
    t.tx=x; t.ty=y;
    t.place=0.95 + Math.hypot(x-t.x,y-t.y)/500;
    t.carry=null;
  }
  function bathClawPlace() {
    bathToolRelease(false);
    saveNow('bath-drop');
  }
  function bathToolAim(e) {
    var p = bathClientToWorld(e);
    if (!p) return;
    var b = bathToolBounds();
    if (bathTool.mode === 'hand') { p.x += bathTool.ox; p.y += bathTool.oy; }
    bathTool.tx = Math.max(b.left, Math.min(b.right, p.x));
    bathTool.ty = Math.max(b.top + 46, Math.min(b.bottom, p.y - (bathTool.mode === 'claw' ? 30 : 0)));
  }
  function bathToolRememberInput(e) {
    bathTool.touchInput = e.pointerType === 'touch' || e.pointerType === 'pen';
  }
  function bathToolTouchControls() {
    return bathTool.touchInput === null ? typeof isMobile !== 'undefined' && isMobile : bathTool.touchInput;
  }
  function bathToolPointerInRoom(e) {
    var p = hearthCSSPoint(e);
    return hearthContains(hearthRoomLayout().scene, p.x, p.y) &&
      !hearthButtons.some(function (b) { return hearthContains(b, p.x, p.y); }) &&
      !(p.x >= 8 && p.x <= 52 && p.y >= 3 && p.y <= 47);
  }
  function bathDirectGrab(e) {
    if (bathTool.mode || !bathMode || gamePaused || bathFading || !bathMainRoomVisible()) return false;
    var p = bathClientToWorld(e);
    if (!p) return false;
    var t = bathTool, guest = bathGuestAt(p.x, p.y), c = bathToolBounds().curve;
    if (!guest && !(bathWater > 0 && p.x > c.x0 && p.x < c.x1 &&
        p.y > c.y0 - 12 && p.y < c.y0 + c.depthAt(p.x) + 4)) return false;
    bathPtrDown = false; hearthClearBoilerHover();
    t.pointer = e.pointerId; t.held = guest; t.mode = guest ? 'hand' : 'stir';
    t.x = t.tx = guest ? guest.s.x : p.x; t.y = t.ty = guest ? guest.s.y : p.y;
    t.ox = t.x - p.x; t.oy = t.y - p.y; t.vx = t.vy = 0;
    if (guest) {
      guest.st = 'play'; guest.manual = true; guest.hop = null;
      guest.s.settled = false; guest.s.squashV = -1.6;
      sfxPlay('jello-wobble', { gain: 0.22 });
    }
    hearthCapture(e);
    canvas.style.cursor = 'grabbing';
    return true;
  }
  function bathToolPointerDown(e) {
    var t = bathTool;
    if (!bathMode || hearthView !== 'bath' || !t.mode || gamePaused || bathFading) return false;
    if (t.pointer !== null || e.button > 0) return true;
    if (!bathToolPointerInRoom(e)) return false;
    bathToolRememberInput(e);
    t.pointer = e.pointerId;
    bathPtrDown = false; hearthClearBoilerHover();
    bathToolAim(e); hearthCapture(e);
    if (t.mode === 'claw') {
      // Track the intended guest until the carriage arrives. On touch,
      // a second tap means carry the guest there before opening the jaws.
      var w = bathClientToWorld(e);
      t.place = 0; t.downX = e.clientX; t.downY = e.clientY;
      t.dragged = false; t.lifted = !!t.held; t.pick = t.carry = null;
      if (!t.held) {
        t.pick = w && bathGuestAt(w.x, w.y);
        bathToolAction('tool-grip');
        t.grabT = 0.65 + Math.hypot(t.tx - t.x, t.ty - t.y) / 510;
      }
    } else t.spraying = true;
    return true;
  }
  function bathToolPointerMove(e) {
    var t = bathTool;
    if (!bathMode || hearthView !== 'bath' || !t.mode || gamePaused || bathFading) return false;
    if (t.pointer !== null) {
      if (t.pointer === e.pointerId) {
        if (t.mode === 'claw' && Math.hypot(e.clientX-t.downX,e.clientY-t.downY)>7) t.dragged=true;
        bathToolAim(e);
      }
      return true;
    }
    if (t.place || t.pick || e.pointerType === 'touch' || e.pointerType === 'pen' || hearthPress || hearthDrag || !bathToolPointerInRoom(e)) return false;
    bathToolRememberInput(e); bathToolAim(e); hearthClearBoilerHover();
    return true;
  }
  function bathToolPointerUp(e) {
    if (bathTool.pointer === null) return false;
    if (bathTool.pointer === e.pointerId) {
      bathToolAim(e); bathTool.pointer = null; bathTool.spraying = false;
      if (bathTool.mode === 'claw') {
        var t=bathTool;
        if (t.held && (t.lifted || t.dragged)) {
          if (t.dragged && Math.hypot(t.tx-t.x,t.ty-t.y)<24) bathClawPlace();
          else bathClawTransfer(t,t.tx,t.ty);
        } else if (t.dragged && t.pick) {
          // A quick swipe can end before the claw reaches its guest.
          t.carry={x:t.tx,y:t.ty};
        }
      }
      if (bathTool.mode === 'hand' || bathTool.mode === 'stir') {
        if (bathTool.held) bathToolRelease(false);
        bathTool.mode = ''; canvas.style.cursor = '';
      }
      try { canvas.releasePointerCapture(e.pointerId); } catch (ignore) {}
      saveNow('bath-tool');
    }
    return true;
  }
  function bathToolRopeStep(h, b) {
    var t = bathTool, rope = t.rope, n = 18, ax = t.railX, ay = b.top;
    if (!rope.length) for (var i = 0; i <= n; i++) {
      var x = ax + (t.x - ax) * i / n, y = ay + (t.y - ay) * i / n;
      rope.push({ x: x, y: y, ox: x, oy: y });
    }
    for (var i = 1; i < n; i++) {
      var p = rope[i], x = p.x, y = p.y;
      p.x += (p.x - p.ox) * 0.97; p.y += (p.y - p.oy) * 0.97 + 300 * h * h;
      p.ox = x; p.oy = y;
    }
    var length = (Math.hypot(t.x - ax, t.y - ay) + (t.mode === 'hose' ? 40 : 3)) / n;
    for (var pass = 0; pass < 8; pass++) {
      rope[0].x = ax; rope[0].y = ay; rope[n].x = t.x; rope[n].y = t.y;
      for (var i = 0; i < n; i++) {
        var a = rope[i], p = rope[i + 1], dx = p.x - a.x, dy = p.y - a.y;
        var d = Math.max(0.01, Math.hypot(dx, dy)), k = (d - length) / d;
        if (i > 0) { a.x += dx * k * 0.5; a.y += dy * k * 0.5; }
        if (i + 1 < n) { p.x -= dx * k * 0.5; p.y -= dy * k * 0.5; }
      }
    }
    rope[0].x = ax; rope[0].y = ay; rope[n].x = t.x; rope[n].y = t.y;
  }
  function bathToolTick(dt) {
    var t = bathTool; t.output = 0;
    if (!bathMode || hearthView !== 'bath' || bathFading || gamePaused) return;
    if (bathTap.left || bathTap.flow > 0.001 || bathTap.settle) bathTapTick(dt);
    if (!t.mode) return;
    if (t.mode === 'hand') { t.x = t.tx; t.y = t.ty; return; }
    if (t.mode === 'stir') {
      // Integrate once per simulation tick, independent of pointer event frequency.
      var dx = t.tx - t.x, dy = t.ty - t.y, length = Math.hypot(dx, dy);
      if (length < 0.25) return;
      var step = Math.min(1, 950 * dt / length);
      t.x += dx * step; t.y += dy * step;
      var c = bathToolBounds().curve;
      if (t.x > c.x0 && t.x < c.x1 && t.y >= c.y0 && t.y < c.y0 + c.depthAt(t.x)) {
        var force = Math.min(4, 115 / length) * step;
        if (liquidToolImpulse(t.x, t.y, 46, dx * force, dy * force) > 0)
          bathVaporImpulse(t.x, t.y, Math.min(1, length / 18));
      }
      return;
    }
    if (t.pick && t.grab && !t.pick.paid) {
      t.tx = t.pick.s.x;
      t.ty = t.pick.s.y - 30;
    }
    var b = bathToolBounds(), steps = Math.max(1, Math.ceil(dt * 120)), h = dt / steps;
    for (var n = 0; n < steps; n++) {
      // Recoil is opposite to the last emitted jet. The carriage spring
      // supports the hose under pressure and rings down as the valve closes.
      if (t.mode === 'hose' && t.flow > 0) {
        var reaction = (t.shower ? 730 : 1840) * t.flow;
        t.vx -= Math.sin(t.tilt) * reaction * h;
        t.vy -= Math.cos(t.tilt) * reaction * h;
        t.tiltV += Math.sin((typeof hearthToolTime === 'number' ? hearthToolTime : 0) * 12 + t.x * 0.13) * reaction * h * 0.005;
      }
      t.vx += ((t.tx - t.x) * 150 - t.vx * 23) * h;
      t.vy += ((t.ty - t.y) * 150 - t.vy * 23) * h;
      var speed = Math.hypot(t.vx, t.vy), limit = 620;
      if (speed > limit) { t.vx *= limit / speed; t.vy *= limit / speed; }
      t.x += t.vx * h; t.y += t.vy * h;
      // The head collides with the same curved copper liner as the particles.
      var q = bathToolProject(t.x, t.y, t.vx, t.vy, t.mode === 'claw' ? 21 : 16);
      t.x = q[0]; t.y = q[1]; t.vx = q[2]; t.vy = q[3];
      var tiltTarget = Math.max(-0.85, Math.min(0.85, t.vx / 350));
      t.tiltV += ((tiltTarget - t.tilt) * 80 - t.tiltV * 12) * h;
      t.tilt += t.tiltV * h;
      if (t.mode === 'hose') {
        // The outlet sits below the head. A head-only collision let a deep
        // aim put the mouth inside copper, where every emitted drop was blocked.
        var mouthX = t.x + Math.sin(t.tilt) * 25, mouthY = t.y + Math.cos(t.tilt) * 25;
        var mouth = bathToolProject(mouthX, mouthY, t.vx, t.vy, 9);
        t.x += mouth[0] - mouthX; t.y += mouth[1] - mouthY;
        t.vx = mouth[2]; t.vy = mouth[3];
      }
      t.railX += (t.x - t.railX) * (1 - Math.exp(-h * 14));
      bathToolRopeStep(h, b);
    }
    if (t.mode === 'claw' && !t.held && t.grab) {
      var best = null, distance = Infinity;
      for (var i = 0; i < bathGuests.length; i++) {
        var g = bathGuests[i], d = Math.hypot(g.s.x - t.x, g.s.y - (t.y + 30));
        if ((!t.pick || t.pick === g) && !g.paid && d < g.s.r + 27 && d < distance) { best = g; distance = d; }
      }
      if (best) {
        t.held = best; best.manual = true; best.hop = null; best.st = 'play';
        best.s.settled = false; sfxPlay('metal-latch', { gain: .28, rate: .87 });
        if (t.carry) bathClawTransfer(t,t.carry.x,t.carry.y);
      }
    }
    t.grabT = Math.max(0, t.grabT - dt);
    if (t.grab && !t.grabT && !t.held) bathSetNotice('Missed. Point the claw at a guest and tap.');
    if (!t.grabT || t.held) { t.grab = false; t.pick = t.carry = null; }
    if (t.place > 0 && t.held) {
      t.place = Math.max(0,t.place-dt);
      var passenger=t.held.s;
      if (!t.place || (Math.hypot(t.tx-t.x,t.ty-t.y)<14 && Math.abs(passenger.vx)<48 &&
          Math.hypot(t.x-passenger.x,t.y+32-passenger.y)<32)) bathClawPlace();
    }
    t.jaw += ((t.held || t.grab ? 0 : 1) - t.jaw) * (1 - Math.exp(-dt * 14));
    var running = t.mode === 'hose' && (t.valve || t.spraying);
    t.flow += ((running ? 1 : 0) - t.flow) * (1 - Math.exp(-dt * (running ? 9 : 20)));
    if (t.mode !== 'hose' || t.flow < 0.02) return;
    t.bank = Math.min(400, t.bank + dt * (t.shower ? 2000 : 3200) * t.flow);
    if (bathPour > 0) { bathSiloQueue(0, bathPour, 20); bathPour = 0; }
    var type = bathSilos.selected;
    var available = hearthDevSupplies() ? Infinity : bathLiquidCount(type);
    // The vessel, not an inventory threshold, determines when water spills.
    // The shared emitter still enforces particle capacity and charges only
    // the liquid that the solver actually accepts.
    var wanted = Math.min(Math.floor(t.bank), available);
    t.bank -= Math.floor(t.bank);
    var emitted = 0, lanes = t.shower ? 5 : 1;
    for (var lane = 0; lane < lanes; lane++) {
      var angle = t.tilt + (lane - (lanes - 1) / 2) * 0.17;
      var dx = Math.sin(angle), dy = Math.cos(angle), speed = t.shower ? 175 : 430;
      var amount = Math.floor(wanted / lanes) + (lane < wanted % lanes ? 1 : 0);
      emitted += bathSiloEmit(type, amount, t.x + dx * 25 + (lane - (lanes - 1) / 2) * 4,
        t.y + dy * 25, dx * speed + t.vx * 0.22, dy * speed + t.vy * 0.12);
    }
    // The shared silo emitter debits only accepted particles and transfers heat.
    t.output = emitted;
    if (emitted) {
      bathStreamAdd(.39 * t.flow, t.shower ? 1.26 : type === 3 ? .82 : 1.08, t.shower ? 4700 : 2850, t.x);
      for (var i = 0; i < bathGuests.length; i++) {
        var g = bathGuests[i], dx = Math.sin(t.tilt), dy = Math.cos(t.tilt);
        var along = (g.s.x - t.x) * dx + (g.s.y - t.y) * dy;
        var across = Math.abs((g.s.x - t.x) * dy - (g.s.y - t.y) * dx);
        if (!g.paid && along > 15 && along < 260 && across < g.s.r + 14 + (t.shower ? along * 0.3 : 0)) {
          g.manual = true; g.hop = null;
        }
      }
    }
    if (!available) { t.valve = false; t.spraying = false; t.flow = 0; t.bank = 0; }
  }
  function bathToolProject(x, y, vx, vy, r) {
    var b = bathToolBounds(), c = b.curve;
    x = Math.max(b.left + r, Math.min(b.right - r, x));
    y = Math.max(b.top + 28 + r, y);
    if (x >= c.x0 && x <= c.x1) return bathProjectWater(x, y, vx, vy, r);
    if (y > b.floor - r) { y = b.floor - r; vy = Math.min(0, vy); vx *= 0.9; }
    return [x, y, vx, vy];
  }
  function bathToolGuestTick(g, dt) {
    if (typeof bathLoftGuest === 'function' && bathLoftGuest(g, dt)) return true;
    var s = g.s, t = bathTool, held = t.held === g, person = g.person;
    var mix = typeof bathMix === 'function' ? bathMix() : null;
    var density = (person ? person.t.density : 0.72) / (mix ? mix.density : 1);
    var resistance = mix ? mix.viscosity : 1;
    if (person && person.pulse > 0) resistance *= 0.15;
    var b = bathToolBounds(), c = b.curve, line = bathWaterline();
    var sample = bathMode && typeof liquidSampleBall === 'function' ? liquidSampleBall(s.x, s.y, s.r, 0) : null;
    // Live guests read dense water beside their displaced volume. Parked
    // offscreen water retains the same conserved cavity-volume waterline.
    if (sample) line = sample.surface;
    // Average the 4px fluid bins in world coordinates only after landing.
    // A moving guest still feels the full displacement against this surface.
    if (sample && person && s.wet > 0.05 && !held && Math.abs(s.vy) < 85 &&
        Math.abs(s._bathLine - line) < 17) {
      line += (s._bathLine - line) * Math.exp(-dt * 16);
    }
    s._bathLine = line;
    var currentX = sample && isFinite(sample.surface) ? sample.vx : 0;
    var currentY = sample && isFinite(sample.surface) ? sample.vy : 0;
    s._bathFlowX = (s._bathFlowX || 0) + (currentX - (s._bathFlowX || 0)) * (1 - Math.exp(-dt * 2));
    s._bathFlowY = (s._bathFlowY || 0) + (currentY - (s._bathFlowY || 0)) * (1 - Math.exp(-dt * 2));
    var steps = Math.max(1, Math.ceil(dt * 120)), h = dt / steps;
    for (var n = 0; n < steps; n++) {
      var inBowl = s.x > c.x0 + s.r && s.x < c.x1 - s.r;
      var wet = inBowl && bathWater > 0 ? skySlimeSubmerged(s, line, sample ? sample.bottom : Infinity) : 0;
      s._impactT = Math.max(0, (s._impactT || 0) - h);
      s._splashT = Math.max(0, (s._splashT || 0) - h);
      if (s.wet < 0.05 && wet >= 0.05) {
        bathGuestSplash(s, line, s.vy);
        if (person) bathPersonEnter(g, s, held, person);
      }
      s.wet = wet;
      s.vy += SKY_SLIME_GRAVITY * (1 - wet / density) * h;
      if (held) {
        // Keep the claw compliant on its cable. A direct grab instead
        // follows the pointer tightly, retaining velocity at release.
        var direct = t.mode === 'hand', spring = direct ? 1450 : 180, damping = direct ? 60 : 22;
        var mass = s._bathMass || 1;
        spring /= mass; damping /= Math.sqrt(mass);
        s.vx += ((t.x - s.x) * spring - s.vx * damping) * h;
        s.vy += ((t.y + (direct ? 0 : s.r + 8) - s.y) * spring - s.vy * damping) * h;
      }
      var drag = Math.exp(-h * wet * resistance * (3.5 + Math.hypot(s.vx, s.vy) * 0.018));
      s.vx = s.vx * Math.exp(-h * BATH_AIR_DRAG) * drag + s._bathFlowX * (1 - drag) * 0.08;
      s.vy = s.vy * drag + s._bathFlowY * (1 - drag) * 0.08;
      // The hose pushes guests along its live stream; their boundary pushes water.
      if (t.mode === 'hose' && t.output > 0) {
        var dx = Math.sin(t.tilt), dy = Math.cos(t.tilt);
        var along = (s.x - t.x) * dx + (s.y - t.y) * dy;
        var across = Math.abs((s.x - t.x) * dy - (s.y - t.y) * dx);
        if (along > 15 && along < 260 && across < s.r + 14 + (t.shower ? along * 0.3 : 0)) {
          var impulse = 220 * t.flow * h / (s._bathMass || 1);
          s.vx += dx * impulse; s.vy += dy * impulse;
          if (person && typeof bathSilos !== 'undefined' && bathSilos.selected === 0 && !held && !g.revisit) {
            person.rinse = 0.15;
            bathScrubPatch(g, s.x - dx * s.r * 0.66, s.y - dy * s.r * 0.66,
              h * t.flow * (t.shower ? 0.14 : 0.27), true);
          }
        }
      }
      var limit = held && t.mode === 'hand' ? 1550 : 650;
      s.vx = Math.max(-limit, Math.min(limit, s.vx)); s.vy = Math.max(-limit, Math.min(limit, s.vy));
      s.x += s.vx * h; s.y += s.vy * h; s._ground = false;
      if (bathMode && typeof bathBellContact === 'function') bathBellContact(g,held);
      bathGuestConstrain(s, b, held);
      s.angle += s.spin * h;
      s.spin *= Math.exp(-h * (0.22 + wet * 2 + (s._ground ? 1.8 : 0)));
      if (s._ground) s.vx *= Math.exp(-h * 1.8);
    }
    s.settled = !held && Math.hypot(s.vx, s.vy) < 3;
    // A guest resting in a dry basin can be filled around. Only a guest
    // standing back on the landing should return to the queue for a jump.
    var waiting = s.settled && s._ground && (s.x <= c.x0 || s.x >= c.x1);
    // Do not change the activity on every crest of a wave. Actual earnings
    // still depend on immersion. Pulling clear or grabbing cancels at once.
    var soaking = !held && s.wet > 0.25;
    if (person) {
      if (soaking) person.bob = 0.42;
      else if (held || !bathWater || !inBowl || s.y + s.r < line - 6) person.bob = 0;
      else person.bob = Math.max(0, person.bob - dt);
      soaking = person.bob > 0;
    }
    g.st = waiting ? 'wait' : soaking ? 'soak' : 'play';
    return true;
  }
  function bathToolCollider() {
    if (!bathMode || hearthView !== 'bath' || (bathTool.mode !== 'hose' && bathTool.mode !== 'claw') || bathFading) return;
    var t = bathTool, r = t.mode === 'claw' ? 17 : 12;
    bathGuestColliders.push(bathToolCircleBoundary(t.x, t.y, r, t.vx, t.vy));
    if (t.mode === 'claw') for (var side = -1; side <= 1; side += 2) {
      var x = side * (13 + t.jaw * 18), y = 36;
      bathGuestColliders.push(bathToolCircleBoundary(t.x + x * Math.cos(t.tilt) + y * Math.sin(t.tilt),
        t.y - x * Math.sin(t.tilt) + y * Math.cos(t.tilt), 7, t.vx, t.vy));
    }
  }
  function bathToolCircleBoundary(x, y, r, vx, vy) {
    var pts = [];
    for (var i = 0; i < 16; i++) { var a = i / 16 * Math.PI * 2; pts.push(x + Math.cos(a) * r, y + Math.sin(a) * r, vx, vy); }
    return { x: x, y: y, hw: r, hh: r, vx: vx, vy: vy, mvx: vx, mvy: vy, pts: pts };
  }
  function bathToolDrawRail(c, b) {
    // This fixed rail is part of the room even when the working head is stowed.
    c.save();
    c.fillStyle = BLD.outline; c.fillRect(b.left - 14, b.top - 17, b.right - b.left + 28, 18);
    c.fillStyle = BLD.metalDark; c.fillRect(b.left - 12, b.top - 15, b.right - b.left + 24, 12);
    c.fillStyle = BLD.metalBase; c.fillRect(b.left - 12, b.top - 15, b.right - b.left + 24, 3);
    c.fillStyle = hearthArtColor(BLD.metalLight, 0.55); c.fillRect(b.left - 12, b.top - 15, b.right - b.left + 24, 1);
    for (var x = b.left; x < b.right; x += 128) {
      c.fillStyle = BLD.metalBase; c.fillRect(x - 4, b.top - 19, 8, 18);
      hearthIronBolt(c, x, b.top - 10, 1.8);
    }
    c.restore();
  }
  function bathToolDraw(c, preview) {
    var t = preview || bathTool;
    if (t.mode !== 'hose' && t.mode !== 'claw') return;
    var b = bathToolBounds(), rope = t.rope;
    c.save(); c.lineCap = 'round'; c.lineJoin = 'round';
    if (preview) bathToolDrawRail(c, b);
    c.fillStyle = BLD.outline; c.fillRect(t.railX - 23, b.top - 21, 46, 31);
    c.fillStyle = BLD.goldDark; c.fillRect(t.railX - 20, b.top - 18, 40, 25);
    c.fillStyle = BLD.goldBase; c.fillRect(t.railX - 19, b.top - 18, 38, 3);
    c.fillStyle = BLD.goldBright; c.fillRect(t.railX - 19, b.top - 18, 35, 1);
    for (var side = -1; side <= 1; side += 2) {
      c.fillStyle = BLD.metalDark; c.beginPath(); c.arc(t.railX + side * 14, b.top - 10, 7, 0, Math.PI * 2); c.fill();
      c.fillStyle = BLD.metalPale; c.beginPath(); c.arc(t.railX + side * 14, b.top - 10, 2, 0, Math.PI * 2); c.fill();
    }
    if (rope.length) {
      c.beginPath(); c.moveTo(rope[0].x, rope[0].y);
      for (var i = 1; i < rope.length; i++) c.lineTo(rope[i].x, rope[i].y);
      c.strokeStyle = BLD.outline; c.lineWidth = t.mode === 'hose' ? 12 : 6; c.stroke();
      c.strokeStyle = t.mode === 'hose' ? BLD.woodDark : BLD.metalBase;
      c.lineWidth = t.mode === 'hose' ? 8 : 3; c.stroke();
      if (t.mode === 'hose') { c.strokeStyle = BLD.goldDark; c.lineWidth = 2; c.stroke(); }
      else for (var i = 1; i < rope.length; i++) {
        var a = rope[i - 1], p = rope[i], length = Math.hypot(p.x - a.x, p.y - a.y);
        for (var k = 0; k < length; k += 9) {
          c.strokeStyle = BLD.metalLight; c.lineWidth = 1.5; c.beginPath();
          c.ellipse(a.x + (p.x - a.x) * k / length, a.y + (p.y - a.y) * k / length, 3, 5,
            -Math.atan2(p.x - a.x, p.y - a.y), 0, Math.PI * 2); c.stroke();
        }
      }
    }
    c.translate(t.x, t.y); c.rotate(-t.tilt);
    c.fillStyle = BLD.outline; c.fillRect(-15, -13, 30, 26);
    c.fillStyle = BLD.metalDark; c.fillRect(-12, -11, 24, 22);
    c.fillStyle = BLD.metalBase; c.fillRect(-11, -11, 22, 3);
    c.fillStyle = BLD.metalLight; c.fillRect(-11, -11, 20, 1);
    c.fillStyle = BLD.goldBase; c.fillRect(-8, -3, 16, 7);
    if (t.mode === 'claw') {
      var spread = 16 + t.jaw * 18;
      for (var side = -1; side <= 1; side += 2) {
        c.beginPath(); c.moveTo(side * 11, 4); c.lineTo(side * spread, 21);
        c.lineTo(side * (spread - 3), 41); c.lineTo(side * (spread - 14), 48);
        c.strokeStyle = BLD.outline; c.lineWidth = 10; c.stroke();
        c.strokeStyle = BLD.metalLight; c.lineWidth = 6; c.stroke();
        c.strokeStyle = BLD.goldPale; c.lineWidth = 1; c.stroke();
      }
    } else {
      c.fillStyle = BLD.outline; c.fillRect(-10, 8, 20, 18);
      c.fillStyle = BLD.goldDark; c.fillRect(-8, 9, 16, 14);
      c.fillStyle = BLD.goldPale; c.fillRect(-8, 21, 16, 2);
      c.fillStyle = BLD.metalDark; c.fillRect(-7, 24, 14, 3);
      c.fillStyle = t.flow > 0.05 ? liquidCatalog[bathSilos.selected].color : BLD.metalDark;
      c.fillRect(-3, -1, 6, 5);
    }
    c.restore();
  }

  // CPU fallback projects onto the same changing contours as the GPU registry.
  function bathToolProjectLiquid(x, y, vx, vy, r) {
    for (var i = 0; i < bathGuestColliders.length; i++) {
      var g = bathGuestColliders[i], dx = x - g.x, dy = y - g.y;
      if (Math.abs(dx) > g.hw + r || Math.abs(dy) > g.hh + r) continue;
      if (g.pts && g.pts.length >= 12) {
        var inside = false, best = Infinity, qx = 0, qy = 0, nx = 0, ny = 0, bvx = 0, bvy = 0;
        for (var j = 0; j < g.pts.length; j += 4) {
          var k = (j + 4) % g.pts.length, ax = g.pts[j], ay = g.pts[j + 1], bx = g.pts[k], by = g.pts[k + 1];
          if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
          var ex = bx - ax, ey = by - ay, length2 = ex * ex + ey * ey;
          var t = skySlimeClamp(((x - ax) * ex + (y - ay) * ey) / Math.max(0.0001, length2), 0, 1);
          var px = ax + ex * t, py = ay + ey * t, d2 = (x - px) * (x - px) + (y - py) * (y - py);
          if (d2 < best) {
            best = d2; qx = px; qy = py; var length = Math.sqrt(Math.max(0.0001, length2));
            nx = ey / length; ny = -ex / length;
            bvx = g.pts[j + 2] * (1 - t) + g.pts[k + 2] * t;
            bvy = g.pts[j + 3] * (1 - t) + g.pts[k + 3] * t;
          }
        }
        if (!inside && best >= r * r) continue;
        x = qx + nx * r; y = qy + ny * r;
        var inward = Math.min(0, (vx - bvx) * nx + (vy - bvy) * ny);
        vx -= nx * inward; vy -= ny * inward; continue;
      }
      var distance = Math.hypot(dx, dy), radius = g.hw + r;
      if (distance >= radius) continue;
      var nx = distance > 0.001 ? dx / distance : 0;
      var ny = distance > 0.001 ? dy / distance : -1;
      x = g.x + nx * radius; y = g.y + ny * radius;
      var inward = Math.min(0, (vx - g.vx) * nx + (vy - g.vy) * ny);
      vx -= nx * inward; vy -= ny * inward;
    }
    return [x, y, vx, vy];
  }
