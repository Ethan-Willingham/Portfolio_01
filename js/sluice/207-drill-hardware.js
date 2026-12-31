  // Keep the original orange drum jacket, and the same cast cab above
  // each successive frame. The upgrade tier travels with the finish so
  // bench previews and wrecks never borrow the player's current hardware.
  var rustyDrumFinish = {top:'#ffe09c', light:'#f7b552', paint:'#e7953c', shade:'#b9521d', base:'#512724',
    edge:'#9b461f', ram:['#39443e','#889482','#ecac56'], vent:'#643022',
    rimLight:'rgba(255,231,165,.57)', ventLight:'rgba(255,197,109,.56)'};
  var hullFinishes = [null];
  ['Cast iron','Bronze bushings','Steel fenders','Rock guards','Rolling guard','Hardfacing','Sealed drive']
    .forEach(function (name, i) {
      hullFinishes.push({name:name, tier:i+1, top:'#ffdfa1', light:'#f7b552', paint:'#d9924e',
        shade:'#ae502e', base:'#652e28', edge:'#9b461f', collar:'#ffd484', collarShade:'#824921',
        roof:'#ffdf91', roofShade:'#864123', glint:'#ffe2a5', ram:rustyDrumFinish.ram});
    });
  var augerFinish = {edge:'#39575b', light:'#9ebfbc', paint:'#598287', shade:'#3d595e', base:'#192b31',
    ram:['#314e53','#98afa9','#cb9956']};
  var tungstenFinish = {paint:'#596063', light:'#858e8a', top:'#d3c7a5', shade:'#394049', edge:'#414b50',
    base:'#21222a', ram:['#403735','#959083','#c5873f'], rimLight:'#b9b59e', ventLight:'#676962', vent:'#262127'};
  var scoopFinish = {light:'#dcffff', paint:'#96f0ef', shade:'#349da8', base:'#174056', edge:'#266279'};

  function drillFinish(level) {
    if (level === 1) return rustyDrumFinish;
    return drillModel(level).auger ? augerFinish : tungstenFinish;
  }

  function hullFinish(level) {
    return hullFinishes[level == null ? upgrades.hullLevel : level] || hullFinishes[1];
  }

  function drillEnamel(g, finish, h) {
    var paint = g.createLinearGradient(0, -h, 0, h);
    paint.addColorStop(0, finish.edge);
    paint.addColorStop(.14, finish.light);
    paint.addColorStop(.36, finish.paint);
    paint.addColorStop(.77, finish.shade);
    paint.addColorStop(1, finish.base);
    return paint;
  }

  // A side view of a tapered screw. Distances run back from the point
  // at (0, 0), in tenths of the drill radius. The sleeve hides the rear
  // flights when the rig is tight against a wall. Pitch stays constant.
  //       core       shadow     steel      face       edge       trim
  var boreMetals = [null,
    ['#3a2922','#394042','#7b8181','#c5c8bc','#fff2ce','#cd7d3d'],
    ['#1c3039','#405765','#8eabb4','#d5e6e6','#f5ffff','#e59a39'],
    ['#1d302e','#3c504d','#98aba1','#d8e3cc','#fff8c4','#e6a740']
  ];

  function drawAuger(g, level, radius, spin, axis, length, finish) {
    var metal = boreMetals[level], unit = radius / 10;
    var back = -Math.min(24, length / unit), shoulder = back + 3.1;
    var h = Math.min(10, 1.6 - shoulder * 0.418);
    var light = Math.cos(axis) - 0.42 * Math.sin(axis);
    var pitch = 6.95;
    var phase = spin / (Math.PI * 2);
    phase -= Math.floor(phase);
    var ink = '#0b1115';
    g.save();
    g.scale(unit, unit);
    g.lineJoin = 'round';
    function steel(size) {
      var sign = light < 0 ? -1 : 1;
      var paint = g.createLinearGradient(0, -size * sign, 0, size * sign);
      paint.addColorStop(0, metal[2]);
      paint.addColorStop(0.19, metal[4]);
      paint.addColorStop(0.36, metal[3]);
      paint.addColorStop(0.65, metal[2]);
      paint.addColorStop(0.86, metal[1]);
      paint.addColorStop(1, metal[2]);
      return paint;
    }
    // The recessed valleys between flights are oxidised on the starter,
    // blue-black on the workshop tools.
    g.beginPath();
    g.moveTo(shoulder - 1, -h + 2);
    g.lineTo(-3.2, -1.6); g.lineTo(-0.57, 0);
    g.lineTo(-3.2, 1.6); g.lineTo(shoulder - 1, h - 2);
    g.closePath();
    g.lineWidth = 1.65; g.strokeStyle = ink; g.stroke();
    var groove = g.createLinearGradient(0, -h, 0, h);
    groove.addColorStop(0, ink);
    groove.addColorStop(0.31, metal[1]);
    groove.addColorStop(0.46, level === 1 ? '#925735' : metal[2]);
    groove.addColorStop(0.65, metal[0]);
    groove.addColorStop(1, ink);
    g.fillStyle = groove; g.fill();
    g.save();
    g.beginPath();
    g.moveTo(shoulder - 1, -h);
    g.lineTo(-2.4, -1.98); g.lineTo(-2.4, 1.98);
    g.lineTo(shoulder - 1, h); g.closePath();
    g.clip();
    // Orthographic projection of the front half of each turn. Advancing
    // by one pitch per revolution carries the bright lip towards the cab.
    // The back half is hidden by the tapered core.
    for (var n = 0; n < 5; n++) {
      var x = -(n + phase) * pitch - 0.4;
      if (x < shoulder - pitch || x > -0.6) continue;
      var width = Math.min(pitch * 0.51, 1.76 - x * 0.118);
      var top = Math.max(0.6, -x * 0.445);
      var bottom = Math.max(0.5, -(x + pitch * 0.5) * 0.445);
      var end = x + pitch * 0.5;
      g.beginPath();
      g.moveTo(x - width, -top);
      g.quadraticCurveTo(x - width * 0.52, -top - 0.5, x, -top);
      g.bezierCurveTo(x + 1.9, -top * 0.7, end - 1.7, bottom * 0.69, end, bottom);
      g.lineTo(end - width, bottom + 0.42);
      g.bezierCurveTo(end - width - 1.92, bottom * 0.75, x - width + 1.7, -top * 0.58, x - width, -top);
      g.closePath();
      g.strokeStyle = ink; g.lineWidth = 1.48; g.stroke();
      g.fillStyle = steel(top); g.fill();
      g.beginPath();
      g.moveTo(x - 0.28, -top + 0.15);
      g.bezierCurveTo(x + 1.45, -top * 0.65, end - 2, bottom * 0.63, end - 0.48, bottom - 0.17);
      g.strokeStyle = level === 3 ? metal[5] : metal[4];
      g.lineWidth = level === 3 ? 1.1 : 0.62; g.stroke();
    }
    g.restore();

    // A sharpened pilot and a dark split between its two ground facets.
    g.beginPath();
    g.moveTo(-4.8, -2.32); g.lineTo(0, 0); g.lineTo(-3.3, 1.7);
    g.lineTo(-5.2, 0.7); g.closePath();
    g.lineWidth = 1.26; g.strokeStyle = ink; g.stroke();
    g.fillStyle = level === 3 ? metal[5] : metal[3]; g.fill();
    g.fillStyle = metal[1];
    g.beginPath(); g.moveTo(-5, 0.45); g.lineTo(-0.24, 0);
    g.lineTo(-3.3, 1.7); g.lineTo(-5.2, 0.7); g.fill();
    g.fillStyle = metal[4];
    g.beginPath(); g.moveTo(-4.8, -2.32); g.lineTo(-0.35, 0);
    g.lineTo(-4.2, -0.81); g.fill();

    // Cast driver, wear ring and a row of pins rotating with the flutes.
    g.fillStyle = ink; g.fillRect(back - 0.5, -h, 4.65, h * 2);
    g.fillStyle = steel(h); g.fillRect(back, 0.84 - h, 3.35, 2 * h - 1.68);
    g.fillStyle = metal[0]; g.fillRect(back + 0.53, 0.26 - h, 2.12, h * 2 - 0.52);
    g.fillStyle = finish ? drillEnamel(g, finish, light < 0 ? -h : h) : metal[5];
    g.fillRect(back + 0.54, 0.82 - h, 1.46, h * 2 - 1.64);
    for (var pin = 0; pin < 6; pin++) {
      var theta = spin + pin * Math.PI / 3;
      if (Math.cos(theta) < 0) continue;
      var y = (h - 1.35) * Math.sin(theta);
      g.fillStyle = ink; g.fillRect(back + 0.76, y - 0.67, 1.47, 1.34);
      g.fillStyle = metal[4]; g.fillRect(back + 0.76, y - 0.62, 1, 0.56);
    }
    g.restore();
  }

  // A single telescoping ram meets the auger collar. The sleeve covers
  // the rear flights when the pilot first touches a close wall.
  function drawMountedAuger(g, level, reach, angle, axis, radius, spin, finish) {
    var x = Math.cos(angle - axis) * reach, y = Math.sin(angle - axis) * reach;
    var length = Math.min(2.4 * radius, Math.max(6, x + 2.55));
    var joint = Math.max(0, x - length + 1.45);
    g.save();
    g.rotate(axis);
    g.save();
    g.rotate(Math.atan2(y, joint));
    drawDrillRam(g, level, finish.ram, Math.hypot(joint, y), upgrades.heatLevel > 0);
    g.restore();
    g.translate(x, y);
    drawAuger(g, level, radius, spin, axis, length, finish);
    g.restore();
  }

  // A fixed shield behind a revolving tunnel cutter. Local +x is the
  // direction of travel. The outside of the cutting blocks reaches x=0.
  // A slight view into the face shows the rock slots between the spokes.
  //    shadow     jacket     light      rim        tooth      accent
  var drumMetals = [null,
    ['#643022','#c36326','#efa044','#738074','#e4d3ac','#dd913e'],
    null, null,
    ['#20222e','#424754','#828993','#9ba1ad','#f2f1e5','#ef702e'],
    ['#1e3342','#416270','#89b8c6','#bca574','#adf3ff','#45c6ef'],
    ['#281d43','#56427c','#aa80c9','#9c78ce','#9efaff','#d586ff'],
    ['#0a2630','#17545a','#47a799','#4dcaba','#bdffe2','#ffca69']
  ];

  // The centre of the plate sits behind the leading edge of its teeth.
  // Use the same eccentricity for the face, its buckets and the sockets
  // in the ground, so the cutter never appears to spin like a side wheel.
  function drawDrum(g, level, radius, spin, axis, length, finish) {
    var p = drumMetals[level], ink = '#101516', unit = radius / 10;
    var rear = -length / unit, angle = spin * 0.5;
    var light = Math.cos(axis) - 0.52 * Math.sin(axis);
    var sign = light < 0 ? -1 : 1;
    g.save();
    g.scale(unit, unit);
    g.lineJoin = 'round';

    function oval(x, rx, ry, fill, outline) {
      g.beginPath(); g.ellipse(x, 0, rx, ry, 0, 0, Math.PI * 2);
      g.fillStyle = fill; g.fill();
      if (outline) {
        g.strokeStyle = ink; g.lineWidth = outline; g.stroke();
      }
    }
    function jacket(x, end, h, paint) {
      g.beginPath();
      g.moveTo(x, -h); g.lineTo(end, -h);
      g.bezierCurveTo(end - 4.2, -h, end - 4.2, h, end, h);
      g.lineTo(x, h);
      g.bezierCurveTo(x - 3.7, h, x - 3.7, -h, x, -h);
      g.closePath();
      g.fillStyle = paint; g.fill();
      g.lineWidth = 0.86; g.strokeStyle = ink; g.stroke();
    }
    function band(a, b, c, d) {
      var paint = g.createLinearGradient(0, -9.6 * sign, 0, 9.6 * sign);
      paint.addColorStop(0, a); paint.addColorStop(0.16, b);
      paint.addColorStop(0.31, c); paint.addColorStop(0.58, d);
      paint.addColorStop(0.91, a); paint.addColorStop(1, d);
      return paint;
    }
    // The stationary jacket and ram collars share the tool enamel.
    var plate = finish ? drillEnamel(g, finish, 9 * sign) : band(p[0], p[1], p[2], p[1]);
    var steel = band(ink, p[3], p[4], p[3]);

    var back = rear + 2.7;
    jacket(back, -6.15, 8.86, plate);
    g.save(); g.clip();
    // A rolled highlight and two small vents leave the flank readable
    // in silhouette. The jacket stays fixed while the front plate spins.
    g.scale(1, sign);
    g.strokeStyle = finish ? finish.rimLight || finish.top : 'rgba(255,231,165,.57)';
    g.lineWidth = .52;
    g.beginPath(); g.moveTo(back + .58, -7.08);
    g.quadraticCurveTo(back + 2.4, -7.55, -9.4, -7.06); g.stroke();
    if (level >= DRUM_TIER) {
      // Worn band at the welded seam on the drum jacket.
      g.fillStyle='#34383b';g.fillRect(back-2,-6.4,10,.59);
      g.fillStyle='#a49c83';g.fillRect(back-1,-5.81,8,.45);
      g.fillStyle='#45474b';g.fillRect(back-2,4.9,10,.68);
      g.fillStyle='#674631';g.fillRect(back+.8,-4.8,2.9,2.55);
      g.fillStyle='#ca893e';g.fillRect(back+.8,-4.8,2.9,1.72);
      g.fillStyle='#eccda0';g.fillRect(back+.92,-4.8,1.67,.56);
      g.fillStyle='#28272b';g.fillRect(back+2.96,-4.1,.78,1);
      g.fillStyle='#696b64';g.fillRect(back+1.63,-1.6,2.7,.5);
    }
    g.lineCap = 'round';
    for (var vent = 0; vent < 2; vent++) {
      var at = 2.1 + vent * 1.76;
      g.strokeStyle = finish ? finish.ventLight || finish.light : 'rgba(255,197,109,.56)'; g.lineWidth = 1.13;
      g.beginPath(); g.moveTo(back + .48, at + .37); g.lineTo(back + 3.17, at + .37); g.stroke();
      g.strokeStyle = finish ? finish.vent || finish.base : p[0]; g.lineWidth = .97;
      g.beginPath(); g.moveTo(back + .48, at); g.lineTo(back + 3.17, at); g.stroke();
    }
    g.restore();
    jacket(back, back + 1.56, 9.04, steel);

    // The lip of the shield overlaps the darker recess behind the rotor.
    oval(-6.5, 3.18, 9.34, p[0], 0.96);
    jacket(-7.28, -5.52, 9.41, steel);
    oval(-5.46, 3.73, 9.41, ink, 0.67);
    oval(-4.96, 3.57, 8.95, p[1], 0);
    oval(-4.55, 3.22, 7.68, '#10181b', 0.53);

    // Spin on the bore axis. The near teeth travel across the side of
    // the drum while the far row passes behind the slotted cutting plate.
    var count = level === 4 ? 6 : level === 7 ? 9 : 8;
    var turn = 2 * Math.PI / count;
    for (var side = -1; side <= 1; side += 2) {
      if (side === 1) {
        // Three paired cutter bars carry smaller picks across the centre.
        g.save(); g.translate(-4.28, 0); g.scale(0.405, 1); g.rotate(angle);
        for (var k = 0; k < 6; k++) {
          g.rotate(Math.PI / 3);
          g.fillStyle = k % 2 ? p[3] : p[1];
          g.fillRect(0, -1.14, 7.96, 2.28);
          g.fillStyle = p[4]; g.fillRect(4.3, -0.94, 2.33, 1.08);
        }
        g.restore();
        oval(-3.68, 1.36, 2.95, p[3], 0.61);
        oval(-3.18, 0.77, 1.62, p[0], 0);
        oval(-3.02, 0.43, 0.86, p[5], 0);
      }
      for (var i = 0; i < count; i++) {
        var a = angle + turn * i, z = Math.cos(a), y = Math.sin(a);
        if ((z >= 0 ? 1 : -1) !== side) continue;
        // A broad backed shoe, silver carbide block and a thin ground edge.
        // The exposed side of the shoe shortens as it turns around the rim.
        var tx = -3.95 + 3.5 * z, ty = 8.49 * y;
        var half = (level === 4 ? 2.58 : 2.05) * Math.abs(z) + 0.68 * Math.abs(y);
        var tail = 1.74 + 2.36 * Math.max(0, z);
        g.save();
        g.translate(tx, ty);
        g.rotate(0.23 * y);
        g.fillStyle = ink;
        g.fillRect(-tail, -half, tail + 0.41, half * 2);
        g.fillStyle = i === 0 ? p[5] : p[3];
        g.fillRect(-tail + 0.42, -half + 0.37, tail - 0.66, 2 * half - 0.74);
        g.fillStyle = p[0];
        g.fillRect(-tail + 0.4, 0, tail * 0.52, half - 0.27);
        g.fillStyle = level >= 5 ? p[5] : p[4];
        g.fillRect(-1.66, -half + 0.36, 1.55, half * 2 - 0.72);
        g.fillStyle = level >= 5 ? p[4] : '#fff4cf';
        g.fillRect(-1.75, -half + 0.38, 1.65, Math.min(0.72, half));
        if (half > 1.45) {
          g.fillStyle = ink; g.fillRect(-1.8, -0.19, 1.83, 0.42);
        }
        g.restore();
      }
    }
    g.restore();
  }

  function drawDrillHead(g, level, x, y, size, spin) {
    g.save();
    g.translate(x, y);
    if (drillModel(level).auger) {
      g.rotate(-0.34);
      g.translate(size * 0.86, 0);
      drawAuger(g, level, size * 0.7, spin, -0.34, size * 1.68, drillFinish(level));
    } else {
      g.rotate(-0.18);
      g.translate(size * 0.75, 0);
      drawDrum(g, level, size * 0.83, spin, -0.18, size * 1.5, drillFinish(level));
    }
    g.restore();
  }

  // The suction bell rides just clear of the ground. Both ends of the
  // lip must clear a ledge before the hose can pay out the full length.
  function siphonMouthOffset() {
    if (player.onGround) return -1.8;
    var feet = player.y + PLAYER_H, cx = player.x + PLAYER_W * 0.5;
    var travel = 9;
    while (travel > 0 && (liquidWorldSolidAt(cx - 8, feet + travel) ||
        liquidWorldSolidAt(cx + 8, feet + travel))) travel--;
    return travel - 1.8;
  }

  // The origin is the centre of the tracks at ground level. A hinged
  // pump fits the drill pin. The intake stays level when the cab banks.
  function drawMountedScoop(g, pinX, pinY, mouth, turn, finish, room) {
    var ink = '#0b1115', steel = boreMetals[2], aqua = scoopFinish;
    var px = Math.min(pinX + 8.4, room == null ? Infinity : room - 6.5);
    var py = Math.min(-7, pinY + 2.8);
    var neck = mouth - 5;
    g.save();
    g.lineCap = g.lineJoin = 'round';
    // A short cast elbow attaches the pump to the same collar as the ram.
    g.beginPath(); g.moveTo(pinX, pinY); g.lineTo(px, py);
    g.strokeStyle = ink; g.lineWidth = 5.6; g.stroke();
    g.strokeStyle = finish.shade; g.lineWidth = 4; g.stroke();
    g.strokeStyle = finish.light; g.lineWidth = 1.6; g.stroke();
    g.fillStyle = ink; g.beginPath(); g.arc(pinX, pinY, 1.5, 0, Math.PI * 2); g.fill();
    g.fillStyle = steel[3]; g.beginPath(); g.arc(pinX, pinY, 0.95, 0, Math.PI * 2); g.fill();

    // A ribbed return hose bends back under the cab to the suction bell.
    g.beginPath(); g.moveTo(0, neck);
    g.bezierCurveTo(0, neck - 6.5, px - 1.6, py + 7.5, px, py);
    g.strokeStyle = ink; g.lineWidth = 5.3; g.stroke();
    g.strokeStyle = steel[1]; g.lineWidth = 3.8; g.stroke();
    g.lineCap = 'butt'; g.setLineDash([1.1, 1.2]);
    g.strokeStyle = steel[2]; g.lineWidth = 4; g.stroke();
    g.setLineDash([]);
    g.strokeStyle = aqua.edge; g.lineWidth = 2.2; g.stroke();
    g.strokeStyle = aqua.light; g.lineWidth = 1; g.stroke();

    // Spun metal hood with a wide rolled rim and recessed intake.
    g.save(); g.translate(0, mouth);
    g.scale(.86 + .14 * mtnEase(-1.8, 7.2, mouth), 1);
    var bell = g.createLinearGradient(-8, 0, 8, 0);
    bell.addColorStop(0, aqua.base); bell.addColorStop(.28, aqua.shade);
    bell.addColorStop(.4, aqua.light); bell.addColorStop(.51, aqua.paint);
    bell.addColorStop(.76, aqua.edge); bell.addColorStop(1, aqua.shade);
    g.beginPath(); g.moveTo(-2.6, -5.8); g.lineTo(2.6, -5.8);
    g.quadraticCurveTo(3.7, -3.7, 8, -2); g.lineTo(8, 0);
    g.lineTo(-8, 0); g.lineTo(-8, -2); g.quadraticCurveTo(-3.7, -3.7, -2.6, -5.8);
    g.closePath(); g.strokeStyle = ink; g.lineWidth = 1.6; g.stroke();
    g.fillStyle = bell; g.fill();
    g.fillStyle = ink; g.fillRect(-3.2, -6.8, 6.4, 1.9);
    g.fillStyle = steel[2]; g.fillRect(-2.8, -6.5, 5.6, 1.15);
    g.fillStyle = steel[4]; g.fillRect(-2.1, -6.5, 1.5, 1.15);
    g.fillStyle = steel[2]; roundRect(g, -8.5, -2.3, 17, 3.4, 1.4, true);
    g.lineWidth = .85; g.stroke();
    g.fillStyle = steel[4]; g.fillRect(-7.5, -2.1, 11, .65);
    g.fillStyle = ink; roundRect(g, -7.45, -.98, 14.9, 1.78, .89, true);
    g.fillStyle = aqua.light; g.fillRect(-5.8, -.57, 11.6, .68);
    g.restore();

    // Reversing the pump for a dump turns the vanes the other way.
    g.translate(px, py);
    g.fillStyle = drillEnamel(g, finish, 5.8);
    g.beginPath(); g.arc(0, 0, 5.8, 0, Math.PI * 2); g.fill();
    g.strokeStyle = ink; g.lineWidth = 1.1; g.stroke();
    g.fillStyle = ink; g.beginPath(); g.arc(0, 0, 4.47, 0, Math.PI * 2); g.fill();
    g.strokeStyle = steel[3]; g.lineWidth = .63; g.stroke();
    for (var bolt = 0; bolt < 4; bolt++) {
      var bx = bolt % 2 ? -3.55 : 3.55, by = bolt < 2 ? -3.55 : 3.55;
      g.fillStyle = ink; g.fillRect(bx - .39, by - .31, .87, .92);
      g.fillStyle = steel[4]; g.fillRect(bx - .43, by - .51, .7, .65);
    }
    g.rotate(turn);
    for (var blade = 0; blade < 3; blade++) {
      g.beginPath(); g.moveTo(0, -.36);
      g.quadraticCurveTo(1.6, -2.2, 3.15, -1.95);
      g.quadraticCurveTo(3.9, -1, 3.75, .2);
      g.quadraticCurveTo(1.8, -.58, .6, .74);
      g.fillStyle = blade ? aqua.paint : aqua.light; g.fill();
      g.rotate(Math.PI * 2 / 3);
    }
    g.fillStyle = steel[4]; g.beginPath(); g.arc(0, 0, 1.05, 0, Math.PI * 2); g.fill();
    g.restore();
  }

  // Locate both clevises on the sprung hull. They stay put when the
  // shield turns. The bench uses the same holes on its level, parked cab.
  function drillRamMounts(reach, angle, axis, radius, pivot) {
    var x = Math.cos(angle - axis) * reach, y = Math.sin(angle - axis) * reach;
    var length = 1.72 * radius;
    var co = Math.cos(axis), si = Math.sin(axis);
    function pin(u, v) {
      var at = pivot && cabWorldPoint(u, v);
      var dx = at ? at.x - pivot.x : (u - 17.8) * RIG_BODY_SCALE * (co < 0 ? -1 : 1);
      var dy = at ? at.y - pivot.y : (v - 15.2) * RIG_BODY_SCALE;
      return {ax:dx * co + dy * si, ay:dy * co - dx * si};
    }
    var high = pin(10.8, 13.35), low = pin(16.33, 17.28);
    // Roll the clevis ring as the boom swings overhead. The two lugs
    // trace opposite sides of an ellipse instead of swapping in one frame.
    // The ring holds still while the cutter spins.
    var roll = Math.max(-1, Math.min(1, (high.ay - low.ay) / 4.2)) * Math.PI * 0.5;
    var span = radius * 0.43, side = Math.sin(roll) * span;
    var offset = Math.cos(roll) * span * 0.39;
    high.bx = x - length + 0.22 + offset;
    low.bx = x - length + 0.22 - offset;
    high.by = y + side * .86;
    low.by = y - side;
    return {x:x, y:y, length:length, rods:[high, low]};
  }

  function drawMountedBore(g, level, reach, angle, axis, radius, spin, pivot) {
    var finish = drillFinish(level);
    if (drillModel(level).auger) {
      drawMountedAuger(g, level, reach, angle, axis, radius, spin, finish);
      return;
    }
    var head = drillRamMounts(reach, angle, axis, radius, pivot);
    var rods = head.rods, p = finish.ram, dark = '#101415';
    g.save();
    g.rotate(axis);
    // Each telescoping cylinder has its own length and angle. The rods
    // push on the stationary backplate, clear of the revolving cutter.
    for (var i = 0; i < rods.length; i++) {
      var a = rods[i], dx = a.bx - a.ax, dy = a.by - a.ay;
      g.save();
      // The lamp hood is on the near side of the stabiliser. Mask
      // only that rod, in the original sprung cab's coordinates.
      if (!i) {
        var lamp = pivot && cabWorldPoint(RIG_LAMP_X, RIG_LAMP_Y);
        var lx = pivot ? lamp.x - pivot.x : (RIG_LAMP_X - 17.8) * RIG_BODY_SCALE;
        var ly = pivot ? lamp.y - pivot.y : (RIG_LAMP_Y - 15.2) * RIG_BODY_SCALE;
        var tilt = pivot ? (player.bodyTiltRender || 0) : 0;
        var scale = pivot ? playerBodyScale() : {x:RIG_BODY_SCALE,y:RIG_BODY_SCALE};
        var mirror = pivot && player.dir < 0 ? -1 : 1;
        var aim = pivot ? drillAnim.pitch + rigLamp.aim : shopLamp.aim;
        g.save();
        g.rotate(-axis);
        g.translate(lx, ly);
        g.rotate(tilt);
        g.scale(scale.x * mirror, scale.y);
        g.rotate(aim);
        roundRect(g, -2.45, -2.5, 4.9, 5, 1.35, false);
        g.restore();
        g.rect(-96, -96, 192, 192);
        g.clip('evenodd');
      }
      g.translate(a.ax, a.ay);
      g.rotate(Math.atan2(dy, dx));
      var distance = Math.hypot(dx, dy);
      if (!i) {
        g.scale(1, .83);
        drawLevelCylinder(g, p, distance);
      } else {
        g.scale(.74, pivot && player.dir < 0 ? -.74 : .74);
        drawDrillRam(g, level, p, distance / .74, upgrades.heatLevel > 0);
      }
      g.restore();
    }
    g.save();
    g.translate(head.x, head.y);
    drawDrum(g, level, radius, spin, axis, head.length, finish);
    g.restore();
    for (var j = 0; j < rods.length; j++) {
      var b = rods[j];
      g.save();
      g.translate(b.bx, b.by);
      if (!j) g.scale(0.82, 0.82);
      g.fillStyle = dark; g.fillRect(0, -1.39, 1.78, 2.78);
      g.fillStyle = p[1]; g.fillRect(0.22, -0.91, 1.22, 1.82);
      g.beginPath(); g.arc(0, 0, 1.49, 0, Math.PI * 2);
      g.fillStyle = dark; g.fill();
      g.beginPath(); g.arc(0, 0, 0.93, 0, Math.PI * 2);
      g.fillStyle = p[2]; g.fill();
      g.fillStyle = dark; g.fillRect(-0.51, -0.21, 1.02, 0.42);
      g.restore();
    }
    g.restore();
  }

  // Slim upper trim cylinder. Its steel rod is pinned under the window
  // and the cylinder rides the shield, opposite the main thrust ram.
  function drawLevelCylinder(g, p, r) {
    var ink = '#0f1415';
    var neck = Math.max(r * 0.33, r - 8.4);
    g.fillStyle = ink; g.fillRect(0, -1.03, r, 2.06);
    g.fillStyle = '#8da19f'; g.fillRect(0, -0.6, r, 1.14);
    g.fillStyle = '#fff8df'; g.fillRect(0, -0.55, r, 0.42);
    g.fillStyle = ink; g.fillRect(neck, -1.53, r - neck, 3.06);
    g.fillStyle = '#465354'; g.fillRect(neck + 0.35, -1, r - neck, 1.96);
    g.fillStyle = '#95aaa6'; g.fillRect(neck + 0.35, -0.96, r - neck, 0.49);
    g.fillStyle = ink; g.fillRect(neck - 0.17, -1.66, 1.56, 3.32);
    g.fillStyle = p[2]; g.fillRect(neck + 0.21, -1.28, 0.81, 2.56);
    g.fillStyle = ink; g.beginPath(); g.arc(0, 0, 1.72, 0, 2 * Math.PI); g.fill();
    g.fillStyle = '#acbdb6'; g.beginPath(); g.arc(0, 0, 1.12, 0, 2 * Math.PI); g.fill();
    g.fillStyle = '#29332f'; g.beginPath(); g.arc(0, 0, .58, 0, Math.PI * 2); g.fill();
  }

  // The larger double-stage ram pushes from the front axle housing.
  function drawDrillRam(g, level, p, reach, heated) {
    var dark = '#101415', r = Math.max(0, reach);
    var barrel = Math.min(r * 0.68, 9.4), travel = Math.max(0, r - barrel);
    g.save();
    if (r > 5) {
      // A loop of flexible supply line hangs below the pressure barrel.
      var bow = Math.min(level >= DRUM_TIER ? 0.65 : level === 1 ? 4 : 3.2, (r - 5) * 0.62);
      g.beginPath(); g.moveTo(0, 0);
      g.bezierCurveTo(1.4, 2 + bow, barrel * .78, 2.4 + bow, barrel - 1, 1.4);
      g.strokeStyle = dark; g.lineWidth = 1.42; g.stroke();
      g.strokeStyle = p[1]; g.lineWidth = 0.38; g.stroke();
    }
    if (travel) {
      g.fillStyle = dark; g.fillRect(barrel - 0.5, -1.75, travel + 0.5, 3.5);
      g.fillStyle = p[1]; g.fillRect(barrel, -1.24, travel, 2.07);
      g.fillStyle = level >= 6 ? p[2] : '#fff0c9'; g.fillRect(barrel, -1.08, travel, 0.55);
      g.fillStyle = p[0]; g.fillRect(barrel, 0, travel, 0.45);
    }
    // A second sleeve pays out of the barrel on a deep stroke. Anchor
    // its collar to the moving sleeve, leaving the bright inner rod free.
    if (travel > 6) {
      var sleeve = (travel - 6) * 0.58, end = barrel + sleeve;
      g.fillStyle = dark; g.fillRect(barrel, -2.13, sleeve, 4.26);
      g.fillStyle = p[0]; g.fillRect(barrel, -1.58, sleeve, 3.05);
      g.fillStyle = p[1]; g.fillRect(barrel, -1.42, sleeve, 0.8);
      g.fillStyle = p[2]; g.fillRect(end - Math.min(1.07, sleeve), -1.91, Math.min(0.76, sleeve), 3.76);
    }
    g.fillStyle = dark; g.fillRect(0, -2.28, barrel, 4.56);
    g.fillStyle = p[0]; g.fillRect(0, -1.72, barrel, 3.4);
    g.fillStyle = p[1]; g.fillRect(0, -1.72, barrel, 0.62);
    if (level >= 6) {
      g.fillStyle = p[2]; g.fillRect(0, -0.53, barrel, 0.53);
    }
    if (heated) {
      for (var i = 0; i < 3; i++) {
        var x = 2.96 + i * 1.18;
        if (x + 1 > barrel) break;
        g.fillStyle = '#8e472c'; g.fillRect(x, -2.27, 0.95, 4.44);
        g.fillStyle = '#ec934d'; g.fillRect(x, -2.08, 0.8, 3.08);
        g.fillStyle = '#ffda88'; g.fillRect(x, -1.35, 0.8, 0.81);
      }
    } else if (barrel > 5.4) {
      g.fillStyle = p[2]; g.fillRect(3.1, -1.68, 1.38, 3.3);
    }
    if (barrel > 6.4) {
      g.fillStyle = dark; g.fillRect(barrel - 1.61, -2.45, 1.94, 4.9);
      g.fillStyle = p[2]; g.fillRect(barrel - 1.24, -2.02, 0.8, 3.87);
    }
    // The pin stays concentric with the pivot through every suspension pose.
    g.fillStyle = dark;
    g.beginPath(); g.arc(0, 0, 3.08, 0, Math.PI * 2); g.fill();
    g.fillStyle = p[0];
    g.beginPath(); g.arc(0, 0, 2.39, 0, Math.PI * 2); g.fill();
    g.strokeStyle = p[1]; g.lineWidth = 0.64;
    g.beginPath(); g.arc(0, 0, 2.04, -2.96, -0.57); g.stroke();
    g.fillStyle = dark;
    g.beginPath(); g.arc(0, 0, 1.6, 0, Math.PI * 2); g.fill();
    g.fillStyle = p[2];
    g.beginPath(); g.arc(0, 0, 1.04, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#2b2520'; g.fillRect(-0.66, -0.17, 1.3, 0.34);
    g.restore();
  }
