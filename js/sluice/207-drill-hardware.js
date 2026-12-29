  // A side view of a tapered screw. Distances run back from the point
  // at (0, 0), in tenths of the drill radius. The sleeve hides the rear
  // flights when the rig is tight against a wall. Pitch stays constant.
  //       core       shadow     steel      face       edge       trim
  var boreMetals = [null,
    ['#3a2922','#394042','#7b8181','#c5c8bc','#fff2ce','#cd7d3d'],
    ['#1c3039','#405765','#8eabb4','#d5e6e6','#f5ffff','#e59a39'],
    ['#1d302e','#3c504d','#98aba1','#d8e3cc','#fff8c4','#e6a740'],
    ['#141a25','#303a4a','#738497','#c2cdd5','#f6fdff','#fc792c'],
    ['#152d3b','#286180','#4babc8','#aff2fd','#ffffff','#e7ad4f'],
    ['#251443','#543384','#9853cd','#e2a9ff','#f6e8ff','#65f5ff'],
    ['#05171e','#0c494e','#20958f','#79f2cd','#e6fff2','#ffc260']
  ];

  function drawBoreBit(g, level, radius, spin, axis, length) {
    var metal = boreMetals[level], unit = radius / 10;
    var back = -Math.min(24, length / unit), shoulder = back + 3.1;
    var h = Math.min(10, 1.6 - shoulder * 0.418);
    var light = Math.cos(axis) - 0.42 * Math.sin(axis);
    var pitch = level === 4 ? 8.2 : level === 7 ? 5.95 : 6.95;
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
    // blue-black on the workshop tools and luminous on the upper tiers.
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
      g.strokeStyle = level >= 6 || level === 3 ? metal[5] : metal[4];
      g.lineWidth = level === 3 ? 1.1 : 0.62; g.stroke();
      if (level === 4 || level === 5) {
        // Tungsten inserts and diamond facets sit on the cutting edge.
        g.fillStyle = level === 4 ? metal[5] : metal[4];
        g.beginPath(); g.moveTo(x - 0.65, -top * 0.51);
        g.lineTo(x + 0.8, -top * 0.58); g.lineTo(x + 1.92, 0);
        g.lineTo(x + 0.87, top * 0.15); g.fill();
      }
    }
    g.restore();

    // A sharpened pilot and a dark split between its two ground facets.
    g.beginPath();
    g.moveTo(-4.8, -2.32); g.lineTo(0, 0); g.lineTo(-3.3, 1.7);
    g.lineTo(-5.2, 0.7); g.closePath();
    g.lineWidth = 1.26; g.strokeStyle = ink; g.stroke();
    g.fillStyle = level === 3 || level >= 6 ? metal[5] : metal[3]; g.fill();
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
    g.fillStyle = metal[5]; g.fillRect(back + 0.54, 0.82 - h, 1.46, h * 2 - 1.64);
    for (var pin = 0; pin < 6; pin++) {
      var theta = spin + pin * Math.PI / 3;
      if (Math.cos(theta) < 0) continue;
      var y = (h - 1.35) * Math.sin(theta);
      g.fillStyle = ink; g.fillRect(back + 0.76, y - 0.67, 1.47, 1.34);
      g.fillStyle = metal[4]; g.fillRect(back + 0.76, y - 0.62, 1, 0.56);
    }
    g.restore();
  }

  // Square tool portraits in the inventory and the seven shop slots.
  function drawDrillHead(g, level, x, y, size, spin) {
    g.save();
    g.translate(x, y);
    g.rotate(-0.34);
    g.translate(size * 0.86, 0);
    drawBoreBit(g, level, size * 0.7, spin, -0.34, size * 1.68);
    g.restore();
  }

  // Solve the piston back from the tip. The bit can remain square to the
  // face even though its pivot sits off-centre on the rocking chassis.
  function drawMountedBore(g, level, reach, angle, axis, radius, spin) {
    var x = Math.cos(angle - axis) * reach, y = Math.sin(angle - axis) * reach;
    var length = Math.min(2.4 * radius, Math.max(6, x + 2.55));
    var joint = Math.max(0, x - length + 1.45);
    g.save();
    g.rotate(axis);
    g.save();
    g.rotate(Math.atan2(y, joint));
    drawDrillRam(g, level, Math.hypot(joint, y), upgrades.heatLevel > 0);
    g.restore();
    g.translate(x, y);
    drawBoreBit(g, level, radius, spin, axis, length);
    g.restore();
  }

  // Telescoping piston between the cab pin and the drill collar.
  var drillRamColours = [null,
    ['#443a2f','#857861','#c68b51'], ['#31474f','#9db3b8','#f3b15a'],
    ['#384941','#9eb39b','#e4af5a'], ['#33383e','#8d999e','#f18b46'],
    ['#35454a','#aba586','#ffdb8a'], ['#372651','#9160c6','#73f0ff'],
    ['#123137','#3a8885','#82f7cd']
  ];
  function drawDrillRam(g, level, reach, heated) {
    var p = drillRamColours[level], dark = '#101415', r = Math.max(0, reach);
    var barrel = Math.min(r, 7.8), travel = Math.max(0, r - barrel);
    g.save();
    if (r > 9) {
      // The hose has reserve length at rest. Pay it out under the ram.
      var bow = Math.min(1, (r - 9) / 5) * 4.5;
      g.beginPath(); g.moveTo(1.4, 1.5);
      g.bezierCurveTo(3.4, 1.7 + bow, r * 0.64, 1.8 + bow * 0.71, r - 2, 1);
      g.strokeStyle = '#101012'; g.lineWidth = 1.63; g.stroke();
      g.strokeStyle = level >= 6 ? p[1] : '#a27e50'; g.lineWidth = 0.44; g.stroke();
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
      g.fillStyle = dark;
      g.fillRect(3.6, -1.7, 0.44, 3.4);
      g.fillRect(4.9, -1.7, 0.44, 3.4);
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
