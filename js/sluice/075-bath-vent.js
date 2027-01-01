  // A sliding plate over the left transom. The instrument below the bath
  // mirrors the same travel, even when a guest stands in front of the grip.
  var bathVentSave = 0, bathVentTickAt = 0;
  function bathVentSet(percent) {
    if (!p3 || !bathMode || bathFading || gamePaused || mobileLandscapeBlocked ||
        bathDesk || hearthHand.rack || hearthHand.silos || !Number.isFinite(percent)) return;
    var level = Math.round(Math.min(100, Math.max(0, percent)));
    var last = Math.round(bathVentOpening() * 100);
    if (last === level) return;
    p3.vent = level / 100;
    bathVentSync();
    // Let the grip pass freely across the notches. Only the stops catch.
    var stop = !level || level === 100, now = performance.now();
    if (stop || (Math.floor(level / 20) !== Math.floor(last / 20) && now > bathVentTickAt)) {
      bathVentTickAt = now + 85;
      sfxPlay('metal-latch', {gain:stop ? .26 : .09, rate:stop ? .82 : 1.13 + .16 * p3.vent});
      if (typeof _hapPulse === 'function') _hapPulse(.05, stop ? .26 : .09, stop ? 24 : 12);
    }
    var owner = p3;
    clearTimeout(bathVentSave);
    bathVentSave = setTimeout(function () {
      if (p3 === owner) saveNow('bath-vent');
    }, 350);
  }
  function bathVentWall() {
    return {x:417, y:BATH_FLOORS[0].fr * TILE - 93, w:212, h:58};
  }
  function bathVentAt(p) {
    var box = bathVentWall();
    return p.x >= box.x && p.x <= box.x + box.w &&
      Math.abs(p.y - box.y - box.h / 2) <= Math.max(box.h / 2, 22 / worldScale);
  }
  function bathVentOffset(x, box) {
    var delta = x - box.x - box.h * .5 - (box.w - box.h) * bathVentOpening();
    return Math.abs(delta) < box.h * .39 ? delta : 0;
  }
  function bathVentSlide(x, box, offset) {
    if (box.w > box.h) bathVentSet((x - box.x - box.h * .5 - offset) * 100 / (box.w - box.h));
  }
  function bathVentDraw(c, box, active) {
    var scale = box.h / 40, w = box.w / scale, travel = w - 40;
    var open = bathVentOpening(), grip = 20 + travel * open;
    c.save(); c.translate(box.x, box.y); c.scale(scale, scale);
    // Recessed casing, blue daylight between the angled slats.
    hearthChamfer(c, 0, 0, w, 40, 5); c.clip();
    bathWash(c, 0, 0, w, 40, ['#ffe298','#b67945','#673922','#cc8950','#46251e']);
    c.fillStyle = '#201820'; c.fillRect(2, 2, w - 4, 36);
    bathWash(c, 4, 5, w - 8, 30, ['#121e2a','#385965','#172635']);
    if (open) {
      var light = .55 + .45 * bathVentFlow();
      for (var i = 0; i < 4; i++) {
        var y = 7 + i * 7;
        c.fillStyle = '#091823'; c.fillRect(8, y, w - 16, 6);
        c.fillStyle = hearthArtColor('#b3f6fa', light); c.fillRect(8, y + 2, w - 16, 3);
        c.fillStyle = '#46747f'; c.fillRect(8, y + 5, w - 16, 1);
      }
      for (var i = 13; i < w - 8; i += 24) {
        c.fillStyle = '#16232d'; c.fillRect(i, 5, 3, 30);
        c.fillStyle = '#6a9195'; c.fillRect(i, 5, 1, 30);
      }
    }
    // The solid shutter slides into the jamb. Ribs travel with it.
    c.save(); c.beginPath(); c.rect(5, 5, w - 10, 30); c.clip();
    bathWash(c, grip, 5, w, 30, ['#734333','#d99257','#b6643d','#85442c','#472629']);
    for (var x = grip + 20; x < w; x += 22) {
      c.fillStyle = '#733720'; c.fillRect(x, 8, 3, 24);
      c.fillStyle = '#edaa68'; c.fillRect(x + 3, 8, 1.5, 24);
    }
    c.restore();
    for (var j = 0; j <= 10; j++) {
      c.fillStyle = j % 5 ? '#c28c51' : '#ffdc87';
      c.fillRect(19 + travel * j / 10, 2, j % 5 ? 1 : 2, j % 5 ? 2 : 4);
    }
    for (var side = 0; side < 2; side++) {
      var edge = side ? w - 10 : 2;
      bathWash(c, edge, 3, 8, 34, ['#753f2c','#eca865','#5b342b'], true);
      hearthIronBolt(c, edge + 4, 9, 2); hearthIronBolt(c, edge + 4, 31, 2);
    }
    // Raised, knurled brass handle rides on the leading edge.
    c.translate(grip, 0);
    c.fillStyle = '#27181b'; hearthChamfer(c, -11, 1, 22, 38, 4); c.fill();
    bathWash(c, -9, 3, 18, 34, ['#8e4f25','#ffde87','#f6b342','#a55729'], true);
    c.fillStyle = active ? '#fff7d9' : '#ffe69c'; c.fillRect(-8, 4, 16, 3);
    c.fillStyle = '#65391d'; c.fillRect(-8, 32, 16, 3);
    for (var j = -5; j <= 5; j += 5) {
      c.fillStyle = '#84421c'; c.fillRect(j - 1, 11, 2, 17);
      c.fillStyle = '#ffe998'; c.fillRect(j + 1, 11, 1, 17);
    }
    c.restore();
  }

  function bathVentBind() {
    var input = p3El.ventSlide, rail = p3El.ventRail, pointer = null, offset = 0;
    function bounds() {
      var r = rail.getBoundingClientRect();
      return {x:r.left, w:r.width, h:r.height};
    }
    function stop() {
      var id = pointer;
      if (id === null) return;
      pointer = null;
      if (input.hasPointerCapture(id)) input.releasePointerCapture(id);
      p3El.vent.classList.remove('held');
    }
    input.stopDrag = stop;
    input.addEventListener('pointerdown', function (e) {
      if (e.button || pointer !== null || bathBusy() || gamePaused || mobileLandscapeBlocked) {
        e.preventDefault(); return;
      }
      e.preventDefault();
      pointer = e.pointerId; input.setPointerCapture(pointer);
      p3El.vent.classList.add('held');
      var box = bounds();
      offset = bathVentOffset(e.clientX, box);
      bathVentSlide(e.clientX, box, offset);
    });
    input.addEventListener('pointermove', function (e) {
      if (e.pointerId === pointer) bathVentSlide(e.clientX, bounds(), offset);
    });
    ['pointerup','pointercancel','lostpointercapture'].forEach(function (type) {
      input.addEventListener(type, function (e) {
        if (e.pointerId !== pointer) return;
        if (type === 'pointerup') bathVentSlide(e.clientX, bounds(), offset);
        stop();
      });
    });
    input.addEventListener('keydown', function (e) {
      if (/^(Arrow(Left|Right|Up|Down)|Home|End|Page(Up|Down))$/.test(e.key)) e.stopPropagation();
    });
    input.addEventListener('input', function () {
      bathVentSet(input.valueAsNumber);
      input.value = Math.round(100 * bathVentOpening());
    });
  }
  function bathVentSync() {
    var a = p3El, rail = a.ventRail, input = a.ventSlide;
    var n = Math.round(100 * bathVentOpening()), rate = Math.round(bathThermal.trend * 10) / 10;
    var text = n ? n + '%' : 'Shut';
    p3Text(a.ventLevel, text);
    p3Text(a.ventRate, bathWater && n ? (rate > 0 ? '+' : '') + rate.toFixed(1) + '°C/s' : '');
    a.vent.classList.toggle('hot', bathThermal.meanC > 48 && !n);
    if (input.valueAsNumber !== n) input.value = n;
    var w = rail.clientWidth, h = rail.clientHeight;
    if (!w || !h) return;
    var active = a.vent.classList.contains('held') || bathHand.target === 'vent';
    var key = [n, active, Math.round(bathVentFlow() * 10), w, h, dpr].join('/');
    if (rail.drawn === key) return;
    rail.drawn = key;
    input.setAttribute('aria-valuetext', n ? n + '% open' : 'Shut');
    if (rail.width !== Math.round(w * dpr)) rail.width = Math.round(w * dpr);
    if (rail.height !== Math.round(h * dpr)) rail.height = Math.round(h * dpr);
    var c = rail.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, w, h);
    bathVentDraw(c, {x:0, y:0, w:w, h:h}, active);
  }
