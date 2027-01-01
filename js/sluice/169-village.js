  // Local coordinates start at the foot of each building.
  // Cache the detailed joinery once. Only light, weather, cloth, vapor and
  // the working parts of the machines need to be drawn on subsequent frames.
  var creekVillage = (function () {
    var ink = '#201f29',
      beam = '#482932',
      copper = '#c0764f',
      gold = '#e8af63';
    var spruce = '#1a3841',
      roof = '#2e6165',
      edge = '#77aaa2',
      pearl = '#fff0b6';
    var cache = {},
      c,
      scene,
      amber,
      vapor;
    function clamp(a) {
      return Math.max(0, Math.min(1, a));
    }
    function box(color, x, y, w, h) {
      c.fillStyle = color;
      c.fillRect(x, y, w, h);
    }
    function path(points) {
      c.beginPath();
      c.moveTo(points[0], points[1]);
      for (var i = 2; i < points.length; i += 2) c.lineTo(points[i], points[i + 1]);
    }
    function shape(color, points) {
      path(points);
      c.closePath();
      c.fillStyle = color;
      c.fill();
    }
    function line(color, size, points) {
      path(points);
      c.strokeStyle = color;
      c.lineWidth = size;
      c.stroke();
    }
    function disc(color, x, y, radius) {
      c.beginPath();
      c.arc(x, y, radius, 0, Math.PI * 2);
      c.fillStyle = color;
      c.fill();
    }
    function span(x, y, w, h) {
      box(ink, x - 1, y - 1, w + 2, h + 2);
      box(beam, x, y, w, h);
      box('#794038', x, y, w, h - 2);
      box('#da8750', x, y, w, 1);
      for (var i = x + 4; i < x + w - 2; i += 19) box(gold, i, y + 2, 1, 1);
    }
    function post(x, y, bottom) {
      box(ink, x - 3.5, y, 7, bottom - y);
      box(beam, x - 2.5, y, 5, bottom - y);
      box('#914938', x - 2.5, y, 3, bottom - y);
      box(copper, x - 2.5, y, 1, bottom - y);
      for (var i = y + 5; i < bottom; i += 38) {
        box(ink, x - 3.5, i, 7, 4);
        box('#53616a', x - 3.5, i, 6, 1);
        box(gold, x - 1, i + 1, 1, 1);
      }
    }
    function timber(x, y, w, h) {
      box(beam, x, y, w, h);
      for (var i = 0; i < h; i += 6) {
        var shade = ['#904638', '#a6553f', '#9e523c', '#ae5d3f', '#9c4937'][(i / 6) % 5];
        box(shade, x, y + i, w, Math.min(h - i, 5.5));
        box('#c8764c', x, y + i, w, 0.65);
        for (var j = 0; j < w - 14; j += 24) {
          var knot = x + j + ((i * 5 + j) % 11);
          box('#69352f88', knot, y + i + 3, 5 + (j % 7), 0.7);
          box('#d98d5766', knot + 4, y + i + 4, 2 + (i % 5), 0.7);
        }
      }
      box('#2b1e2b66', x, y, w, 8);
      post(x + 2, y, y + h);
      post(x + w - 2, y, y + h);
    }
    function stone(x, w, h) {
      box(ink, x, -h, w, h);
      for (var i = 0; i < h - 2; i += 5) {
        for (var j = -i % 11; j < w - 1; j += 14) {
          var start = Math.max(j, 1),
            width = Math.min(j + 13, w - 1) - start;
          if (width < 1) continue;
          box((j + i) % 3 ? '#49454a' : '#5e5251', x + start, i + 1 - h, width, 4.5);
          box('#918073', x + start, i + 1 - h, width, 0.9);
        }
      }
      span(x - 1, -h - 3, w + 2, 3);
    }
    function brace(x, y, dx, dy) {
      var points = [x, y, x + dx, y + dy];
      line(ink, 6, points);
      line('#734337', 4, points);
      line(copper, 1, [x, y - 1, x + dx, y + dy - 1]);
    }
    // The outer roof lines double as ledges where snow settles.
    function eave(x, y, w, h, gapLeft, gapRight, maxDepth) {
      span(x + 2, y - 1, w - 4, 5);
      for (var i = 5; i < w; i += 10) box('#37232b', x + i, y + 3, 4, 4);
      shape(ink, [x - 2, y + 1, x + 9, y - h - 2, x + w - 9, y - h - 2, x + w + 2, y + 1]);
      shape(roof, [x, y, x + 10, y - h, x + w - 10, y - h, x + w, y]);
      for (var j = 0; j < w; j += 12) {
        var start = x + 10 + (j / w) * (w - 20);
        line(spruce, 2, [start, y - h, x + j, y]);
        line(edge, 0.7, [start - 1, y - h, x + j - 1, y]);
      }
      box(edge, x, y - 2, w, 1.5);
      box('#568887', x + 10, y - h, w - 20, 1.2);
      // Leave the dormer face exposed in front of the main roof.
      var top = y - h - 1;
      if (gapLeft == null) scene.ledges.push([x + 10, top, x + w - 10, top, maxDepth]);
      else {
        scene.ledges.push([x + 10, top, gapLeft, top]);
        scene.ledges.push([gapRight, top, x + w - 10, top]);
      }
    }
    function gable(x, y, w, h) {
      var l = x - w / 2,
        r = x + w / 2,
        peak = y - h;
      c.save();
      path([l, y, x, peak, r, y]);
      c.closePath();
      c.clip();
      timber(l, peak, w, h);
      post(x, peak, y);
      brace(l + 6, y - 2, w * 0.45, -h * 0.62);
      brace(r - 6, y - 2, -w * 0.45, -h * 0.62);
      c.restore();
      span(l, y - 2, w, 5);
      line('#301e2bc4', 11, [l, y + 1, x, peak + 1, r, y + 1]);
      line(ink, 10, [l - 4, y + 1, x, peak - 4, r + 4, y + 1]);
      line(roof, 7, [l - 4, y + 1, x, peak - 4, r + 4, y + 1]);
      line(edge, 1.8, [l - 5, y - 2, x, peak - 7, r + 5, y - 2]);
      line('#c58354', 1.5, [l - 1, y + 3, x, peak + 1, r + 1, y + 3]);
      scene.ledges.push([l - 5, y - 3, x, peak - 8], [x, peak - 8, r + 5, y - 3]);
    }
    // The name and little steam mark are painted on the siding.
    function bathLettering() {
      c.save();
      c.translate(-36, -74);
      c.font = 'bold 15px monospace';
      c.textAlign = 'center';
      c.fillStyle = beam;
      c.fillText('БАНЯ', 8, 2);
      c.fillStyle = '#ffe1a6';
      c.fillText('БАНЯ', 8, 1);
      line('#ffe1a6', 1.6, [-33, -3, -30, 0, -23, 0, -20, -3]);
      for (var j = -1; j <= 1; j++) {
        var x = -26 + j * 4;
        line('#ffe1a6', 1.4, [x, -5, x + 1, -8, x - 1, -10, x, -12]);
      }
      box('#67352d70', -35, -6, 68, 0.8);
      c.restore();
    }
    // The same enamel board hangs from two brass pins at both works.
    // Keep its lettering clear above the cab, even at the wide zoom.
    function closedBoard(x, y, pin, tilt) {
      c.save();
      c.translate(x, y);
      var cord = [-19,-7,0,pin-y,19,-7];
      line(ink, 2.1, cord);
      line('#cc9c6b', 0.85, cord);
      disc(ink, 0, pin-y, 2.4);
      disc(gold, 0, pin-y, 1.2);
      c.rotate(tilt);
      box('#1b1922aa', -25, -7, 52, 19);
      box(ink, -26, -9, 52, 18);
      box('#d09961', -25, -8, 50, 15.5);
      box('#783531', -24, -7, 48, 13.5);
      box('#ffdf9b', -24, -8, 48, 0.7);
      for (var side=-1;side<=1;side+=2) {
        disc(ink, side * 21.5, 0, 1.15);
        disc(gold, side * 21.5, -0.25, 0.7);
      }
      c.font = 'bold 10px monospace';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillStyle = '#fff1c3';
      c.fillText('CLOSED', 0, 0.25, 38);
      c.restore();
    }
    function lantern(x, y) {
      line(ink, 1.5, [x, y - 8, x, y + 6]);
      box(ink, x - 4, y - 4, 8, 10);
      box('#b45836', x - 3, y - 3, 6, 8);
      box(scene.closed ? '#443238' : '#ffb256', x - 2, y - 2, 4, 6);
      shape(ink, [x - 5, y - 3, x - 2, y - 6, x + 2, y - 6, x + 5, y - 3]);
      box(gold, x - 3, y - 5, 5, 1);
      box(ink, x - 2, y + 6, 4, 2);
      scene.lamps.push([x, y]);
    }
    function panes(x, y, w, h, lit, arched) {
      var light = c.createLinearGradient(0, y, 0, y + h);
      light.addColorStop(0, lit ? '#fff6b3' : '#336070');
      light.addColorStop(1, lit ? '#ff9a39' : '#1e303e');
      if (arched) {
        c.beginPath();
        c.arc(x, y + w / 2, w / 2, Math.PI, 2 * Math.PI);
        c.lineTo(x + w / 2, y + h);
        c.lineTo(x - w / 2, y + h);
        c.fillStyle = light;
        c.fill();
      } else {
        box(light, x - w / 2, y, w, h);
        for (var m = 9; m < w - 4; m += 9) box(beam, x - w / 2 + m - 1, y, 1.5, h);
        box(beam, x - w / 2, y + 6, w, 1.5);
        return;
      }
      if (!lit) {
        line('#bbe1db55', 1.5, [x - w * 0.33, y + w * 0.62, x + w * 0.08, y + w * 0.12]);
        box('#cc783d', x - w * 0.35, y + h - 4, w * 0.2, 3);
      }
      box(beam, x - 0.85, y, 1.7, h);
      box(beam, x - w / 2, y + w / 2, w, 1.7);
      if (h - w / 2 > 10) box(beam, x - w / 2, y + h * 0.68, w, 1.5);
    }
    function windowFrame(x, y, w, h, arched) {
      for (var i = 3; i > 0; i--) {
        var color = [null, beam, '#f1b870', ink][i];
        if (arched) {
          disc(color, x, y + w / 2, w / 2 + i);
          box(color, x - w / 2 - i, y + w / 2, w + i * 2, h - w / 2);
        } else box(color, x - w / 2 - i, y - i, w + i * 2, h + i);
      }
      span(x - w / 2 - 4, y + h, w + 8, 3);
      panes(x, y, w, h, false, arched);
      // Bake lit glass once as well. A small separate sprite per opening
      // keeps the mullions aligned while allowing staggered lights.
      var front = c,
        glass = document.createElement('canvas');
      glass.width = w * 2;
      glass.height = h * 2;
      c = glass.getContext('2d');
      c.scale(2, 2);
      panes(w / 2, 0, w, h, true, arched);
      c = front;
      scene.windows.push([x, y, w, h, glass]);
    }
    function barrel(x, y, w, h) {
      box(ink, x - w / 2 - 1, y - 1, w + 2, h + 2);
      var round = c.createLinearGradient(x - w / 2, 0, x + w / 2, 0);
      round.addColorStop(0, beam);
      round.addColorStop(0.15, '#b86840');
      round.addColorStop(0.3, '#d3874d');
      round.addColorStop(0.54, '#ac5639');
      round.addColorStop(0.9, beam);
      round.addColorStop(1, '#874438');
      box(round, x - w / 2, y, w, h);
      for (var a = -1.4; a < 1.5; a += 0.28) {
        var stave = x + (Math.sin(a) * w) / 2;
        box('#31172899', stave, y, 1, h);
        box('#f8cc7b55', stave + 1, y, 0.6, h);
      }
      var hoop = h > 30 ? 5 : 2;
      for (var j = 0; j < 2; j++) {
        var top = j ? y + h - hoop - 3 : y + 3;
        box(ink, x - w / 2 - 1, top - 1, w + 2, hoop + 2);
        box(spruce, x - w / 2 - 1, top, w + 2, hoop);
        box('#769796', x - w / 2 - 1, top, w + 2, 1);
        box(edge, x - w / 2 + 3, top, w / 4, hoop - 0.5);
        if (hoop > 2) for (var k = -19; k <= 19; k += 9) disc(gold, x + k, top + 2, 1);
      }
    }
    function stack(x, y, h) {
      box(ink, x - 7, y, 14, h);
      box('#66463f', x - 5, y, 10, h);
      for (var i = 0; i < h; i += 5) {
        box('#976045', x - 5, y + i, 6, 4);
        box(beam, x + (i % 2 ? -2 : 2), y + i, 1, 4);
      }
      span(x - 9, y, 18, 5);
      box(edge, x - 9, y, 18, 1.5);
    }
    function pulley(x, y) {
      disc(ink, x, y, 5.5);
      disc('#ad6641', x, y, 4.1);
      disc(beam, x, y, 2.9);
      disc(gold, x, y, 1.5);
    }

    // Coils of clean linen in a willow basket.
    function hamper(x, y) {
      line(ink, 2.5, [x - 9, y - 10, x - 6, y - 20, x + 6, y - 20, x + 9, y - 10]);
      for (var i = 0; i < 3; i++) {
        var rx = x + (i - 1) * 6, ry = y - 13 - (i === 1 ? 3 : 0);
        disc(ink, rx, ry, 4.5);
        disc(i ? '#fbe3b1' : '#79bda9', rx, ry, 3.6);
        disc(i ? '#c08054' : '#407579', rx, ry, 2);
        disc('#ffe5b5', rx + 0.4, ry, 1);
      }
      shape(ink, [x - 13, y - 13, x + 13, y - 13, x + 10, y, x - 10, y]);
      for (var r = 0; r < 4; r++) {
        var w = 9 + r * 0.66;
        box('#9d542e', x - w, y - 3 - 3 * r, w * 2, 2.4);
        for (var j = -w + r % 2; j < w - 2; j += 4) box('#e49f57', x + j, y - 3 - 3 * r, 2.5, 1.45);
      }
      box('#fdc677', x - 12, y - 12, 24, 1);
    }

    // Spruce storm doors close over the curtain. Iron straps pin the
    // leaves together, while the laundry remains out in the wind.
    function stormDoors() {
      box(ink, 20, -80, 44, 80);
      for (var i = 0; i < 6; i++) {
        var x = 21 + i * 7 + (i < 3 ? 0 : 0.5);
        box(i % 2 ? '#2e5253' : '#345e5b', x, -79, 6.5, 76);
        box('#669288', x, -77, 0.9, 72);
        box(spruce, x + 4, -74 + (i * 9) % 49, 1, 12 + (i * 5) % 9);
      }
      for (var side = 0; side < 2; side++) {
        var hinge = side ? 62 : 22, end = side ? 45 : 39;
        line(ink, 5, [hinge, -15, end, -32]);
        line('#446e65', 3, [hinge, -15, end, -32]);
        for (var rail = -72; rail <= -10; rail += 62) {
          line(ink, 4.5, [hinge, rail, end, rail]);
          line('#5c6461', 1.8, [hinge, rail-1, end, rail-1]);
          disc('#ca945f', end, rail, 1.1);
        }
      }
      box(ink, 36, -34, 12, 4);
      box('#b68052', 37, -33, 10, 1.6);
      box(ink, 39, -33, 6, 8);
      box(gold, 40, -31, 4, 5);
      closedBoard(42, -51, -73, -0.055);
    }
    function lodge() {
      stack(57, -217, 69);
      stack(78, -201, 56);
      timber(-95, -155, 190, 150);
      stone(-99, 198, 11);
      // The drying loft vents through a small louvred dormer.
      eave(-107, -155, 214, 28, -66, -22);
      gable(-44, -159, 62, 35);
      box(ink, -57, -178, 26, 17);
      for (var slot = -177; slot < -161; slot += 4) {
        box('#753832', -56, slot, 24, 2);
        box('#c78557', -56, slot, 24, 0.7);
      }
      post(9, -150, -12);
      // The laundry room has high strip windows. The door alongside
      // leads onto the drying balcony.
      windowFrame(-65, -144, 36, 16);
      windowFrame(-20, -144, 36, 16);
      windowFrame(67, -142, 27, 17);
      box(ink, 19, -148, 24, 39);
      box('#61352c', 21, -146, 20, 37);
      box(spruce, 23, -143, 16, 15);
      box(scene.closed ? '#2a464f' : '#bba36a', 23, -143, 7, 14);
      box(scene.closed ? '#345866' : '#f4ce82', 32, -143, 7, 14);
      box(beam, 23, -139, 16, 1.5);
      // Wall pulley for the drying line, with the return secured to a cleat.
      line(ink, 2.2, [89, -123, 92, -150, 96, -152]);
      line(gold, 0.8, [89, -123, 92, -150, 96, -152]);
      pulley(96, -152);
      box(beam, 30, -143, 2, 15);
      box('#a97249', 23, -125, 16, 1);
      disc(gold, 37, -123, 1.3);
      // A balcony with carved balusters and a rack of fresh towels.
      span(-102, -107, 204, 6);
      for (var a = -96; a <= 96; a += 8) {
        box(beam, a - 2, -120, 4, 14);
        box(copper, a - 1.5, -118, 2, 10);
        box(gold, a - 1.5, -115, 3, 3);
      }
      span(-103, -122, 206, 3);
      eave(-109, -95, 218, 10);
      brace(-90, -55, 19, -34);
      brace(90, -55, -26, -34);
      for (var n = 0; n < 3; n++) windowFrame(-73 + n * 30, -61, 18, 35, true);
      // The live curtain occupies [20,64] by [-80,0].
      post(16, -89, 0);
      post(68, -89, 0);
      span(12, -87, 60, 6);
      if (scene.closed) stormDoors();
      bathLettering();
      lantern(5, -76);
      lantern(80, -76);
      // The bath exhaust sits below the left eave, in view even when
      // the top of the roof is above a short landscape screen.
      box(ink, -113, -84, 27, 19);
      box(beam, -112, -83, 25, 17);
      box(ink, -110, -81, 21, 13);
      for (var l = -80; l < -68; l += 4) {
        box(roof, -109, l, 19, 2);
        box(edge, -109, l, 19, 0.7);
      }
      for (var rail = -84; rail <= -68; rail += 16) {
        box(ink, -114, rail, 29, 4);
        box(copper, -113, rail + 1, 27, 2);
        box(gold, -113, rail + 1, 27, 0.65);
        for (var pin = -112; pin <= -88; pin += 24) disc(beam, pin + 0.5, rail + 2, 0.9);
      }
      if (scene.closed) ventSlide(0);
      // The pipe bridge enters the laundry here. Leave the curtain free.
      pipe([98, -62, 85, -62, 85, -32, 73, -32]);
      box(ink, 79, -54, 12, 6);
      box('#9f724a', 80, -53, 10, 3);
      disc(ink, 85, -44, 6.5);
      disc('#bb5238', 85, -44, 5.3);
      disc(beam, 85, -44, 3.7);
      line('#f6ae68', 1.6, [81, -44, 89, -44]);
      line('#f6ae68', 1.6, [85, -48, 85, -40]);
      barrel(86, -23, 18, 22);
      post(-77, -12, 0);
      post(-38, -12, 0);
      span(-85, -14, 55, 4);
      // A folded stack on the slatted bench and a basket beside it.
      for (var r = 0; r < 3; r++) {
        var y = -18 - r * 4, x = -67 + (r === 1 ? -2 : 1);
        box(ink, x, y, 20, 5);
        box(r === 1 ? '#66b1a8' : '#efd7a3', x + 1, y + 1, 18, 3);
        box(r === 1 ? '#ffe8bd' : '#aa4932', x + 4, y + 1, 1.5, 3);
      }
      hamper(-15, -1);
    }
    function waterworks() {
      stone(-104, 208, 9);
      // Each vent comes up through its own tank lid. The feed line
      // crosses behind the vats, with the inspection ladder at the bank.
      pipe([-105, -62, -97, -62, -97, -116, 64, -116, 64, -98]);
      for (var k = -89; k < 60; k += 36) {
        box(ink, k, -122, 5, 12);
        box('#758380', k + 1, -121, 2, 10);
      }
      for (var i = -1; i <= 1; i++) {
        var x = i * 64;
        post(x - 20, -56, -7);
        post(x + 20, -56, -7);
        if (i < 1) pipe([x, -116, x, -98]);
        var vent = x - 15, top = i === -1 ? -139 : i === 0 ? -108 : -128;
        box(ink, vent - 4, top, 9, -top - 99);
        box('#6d6d69', vent - 3, top, 6, -top - 99);
        box('#beb59a', vent - 3, top, 2, -top - 100);
        box(ink, vent - 6, top, 13, 5);
        box('#7d4840', vent - 5, top + 1, 11, 2);
        scene.ledges.push([x - 26, -101, x + 26, -101, 4]);
        barrel(x, -97, 53, 66);
        box(ink, x - 27, -101, 54, 6);
        box(roof, x - 26, -100, 52, 4);
        box(edge, x - 25, -100, 50, 1);
        box(ink, x + 8, -87, 12, 46);
        box(gold, x + 9, -86, 10, 44);
        box('#162432', x + 10, -85, 8, 42);
        for (var j = 1; j <= 3; j++) box(pearl, x + 19, -85 + j * 10, 3, 1);
        // Faded inventory numbers stencilled directly onto the staves.
        c.save();
        c.translate(x - 8, -65);
        c.rotate(i * 0.045);
        c.font = 'bold 15px monospace';
        c.fillStyle = '#ffe9afbe';
        c.textAlign = 'center';
        c.fillText('0' + (i + 2), 0, 5);
        box('#64332380', -9, -1, 18, 1);
        c.restore();
        box(ink, x - 5, -31, 10, 18);
        box(copper, x - 3, -31, 6, 18);
        disc(ink, x, -30, 8);
        disc(spruce, x, -30, 6);
      }
      pipe([-97, -62, -90, -62, -90, -17, 66, -17]);
      for (var y = -117; y < -11; y += 9) {
        box(ink, -105, y, 15, 3);
        box('#8f8d78', -104, y, 14, 1);
      }
      for (var rail = -106; rail <= -92; rail += 14) {
        box(ink, rail, -122, 4, 114);
        box('#8a7666', rail + 1, -121, 1.4, 111);
      }
    }
    function valves() {
      for (var i = 0; i < 3; i++) {
        var tank = bathSiloTank(i),
          x = (i - 1) * 64;
        var info = tank && bathSiloLiquid(tank.type) ? liquidCatalog[tank.type] : null;
        var level = info ? clamp(tank.count / BATH_SILO_CAPACITY) : 0;
        var rim = info && bathSilos.selected === tank.type ? '#ffe997' : '#8aaaaf';
        if (level > 0) {
          box(info.color, x + 10, -43 - level * 42, 8, level * 42);
          box('#fff7e0ad', x + 10, -43 - level * 42, 8, 1.2);
        }
        box('#cbe6ff7a', x + 11, -84, 1.5, 41);
        c.strokeStyle = rim;
        c.lineWidth = 1.8;
        c.beginPath();
        c.arc(x, -30, 5.5, 0, Math.PI * 2);
        c.stroke();
        line(rim, 1.4, [x - 5, -30, x + 5, -30]);
        disc(rim, x, -30, 1.8);
      }
    }
    function pipe(points) {
      line(ink, 9, points);
      line('#814131', 6, points);
      c.save();
      c.translate(-0.5, -1.3);
      line('#d48752', 3, points);
      line('#f6be75', 0.9, points);
      c.restore();
    }
    // A steel arch carries the hot water line over the lake. It can span
    // different shore distances on earlier world seeds.
    function aqueduct(width) {
      var sections = Math.ceil(width / 41),
        step = width / sections;
      var rise = Math.min(42, width * 0.12);
      function y(t) {
        return -62 + rise * (2 * t - 1) * (2 * t - 1);
      }
      var points = [];
      for (var i = 0; i <= sections; i++) {
        var x = step * i,
          foot = y(i / sections);
        points.push(x, foot);
        line(spruce, 3, [x, -63, x, foot]);
        if (i < sections) line('#3d5154', 1.6, [x, foot, x + step, -62]);
      }
      line(ink, 6, points);
      line(roof, 3.5, points);
      line('#518983', 1.5, points);
      pipe([0, -62, width, -62]);
      for (var j = 0; j <= sections; j++) {
        var at = step * j;
        box(ink, at - 3, -68, 6, 12);
        box(roof, at - 2, -67, 4, 10);
        box(edge, at - 2, -67, 1.5, 10);
        box(gold, at - 1, -64, 2, 2);
        if (j > 0 && j < sections && j % 3 === 2) lantern(at, y(j / sections) + 8);
      }
      post(3, -65, 0);
      post(width - 3, -65, 0);
      scene.ledges.push([0, -67, width, -67]);
    }

    // The apron uses an alternating granite bond with a sandstone curb.
    // Bake the whole repeat, then pick the correct tile even when a shaft
    // cuts the apron short. No full canvas gradients per tile or frame.
    var granite;
    function makeGranite() {
      granite = document.createElement('canvas');
      granite.width = 16 * TILE;
      granite.height = 2 * TILE;
      c = granite.getContext('2d');
      c.scale(2, 2);
      var palette = ['#52494a', '#494348', '#544a48', '#534e52', '#5c5351'];
      box('#292830', 0, 0, TILE * 8, TILE);
      for (var row = 0; row < 3; row++) {
        var y = 5 + 9 * row,
          n = row === 1 ? 10 : 12;
        for (var j = -1; j < n; j++) {
          var index = (j + n) % n;
          var left = Math.floor((TILE * 8 * j) / n) + (row === 1 ? 13 : 0);
          var right = Math.floor((TILE * 8 * (j + 1)) / n) + (row === 1 ? 13 : 0) - 1;
          var tone = Math.floor(tileHash01(row, index, 3) * palette.length);
          var bevel = 1 + 2 * tileHash01(row, index, 8);
          shape(palette[tone], [
            left,
            y + 1,
            left + 1,
            y,
            right - 1,
            y,
            right,
            y + 1,
            right,
            y + 7,
            right - bevel,
            y + 8,
            left + 1,
            y + 8,
            left,
            y + 7
          ]);
          line('#938079', 0.7, [left + 0.5, y + 3, left + 1, y + 0.5, right - bevel, y + 0.5]);
          box('#372e36', left + 2, y + 7, right - left - 4, 1);
          for (var i = 0; i < 3; i++) {
            var x = left + 1 + (right - left - 5) * tileHash01(row, index, i + 23);
            box(i ? '#25253466' : '#baa08666', x, y + 1.5 + tileHash01(index, row, i + 7) * 4, 1 + i, 0.75);
          }
        }
      }
      var shadow = c.createLinearGradient(0, 4, 0, TILE);
      shadow.addColorStop(0, '#2218249d');
      shadow.addColorStop(0.28, '#33232a14');
      shadow.addColorStop(1, '#171522ac');
      box(shadow, 0, 4, TILE * 8, TILE - 4);
      for (var k = 0; k < 8; k++) {
        box('#887061', k * TILE, 0, TILE - 1, 3.5);
        box('#b3967a', k * TILE, 0, TILE - 2, 1);
        box('#62443f', k * TILE, 3, TILE - 2, 1);
        if (k === 2 || k === 6) {
          // A small iron drain set into the masonry.
          box(ink, k * TILE + 5, 16, 16, 7);
          box('#747275', k * TILE + 5, 16, 16, 1);
          for (var slot = 0; slot < 5; slot++) box('#4a565b', k * TILE + 6 + slot * 3, 17, 1.5, 5);
        }
      }
    }
    function foundation(col, x, y) {
      if (!granite) makeGranite();
      ctx.drawImage(granite, (col % 8) * 2 * TILE, 0, 2 * TILE, 2 * TILE, x, y, TILE, TILE);
    }
    function fence(width) {
      var l = -width / 2,
        r = width / 2;
      span(l, -17, width, 3);
      span(l, -8, width, 3);
      for (var p = l + 2; p <= r; p += (width - 4) / 2) {
        post(p, -20, 0);
        box(ink, p - 4, -22, 8, 3);
        box('#8b6150', p - 3, -22, 6, 1);
      }
      // Small alpine blooms and patches of creeping thyme break the rails.
      for (var i = 0; i < 26; i++) {
        var x = l + 3 + tileHash01(i, 5, width) * (width - 6);
        var rise = 3 + tileHash01(i, 6, width) * 10,
          lean = Math.sin(i * 3.71) * 5;
        shape(i % 2 ? '#445449' : '#69724c', [x - 2, 0, x + lean, -rise, x + 1, 0]);
        if (i % 6 === 0) disc(i % 4 ? '#df994d' : '#e7cc8b', x + lean, -rise, 1.3);
      }
      scene.ledges.push([l, -18, r, -18, 2]);
    }
    function street(home, pad, y) {
      var night = bathNightK();
      draw('shortRail', home + 96, y, 58, 30, fence, night, 46);
      draw('rail', home + 220, y, 76, 30, fence, night, 66);
      if (ENABLE_BATH && banyaX > pad + 210) draw('eastRail', pad + 151, y, 105, 30, fence, night, 94);
    }

    function lightSprite(steam) {
      var img = document.createElement('canvas');
      img.width = img.height = 80;
      var g = img.getContext('2d'),
        ramp = g.createRadialGradient(40, 40, 0, 40, 40, 40);
      var rgb = steam ? '231,248,255' : '255,146,48';
      ramp.addColorStop(0, 'rgba(' + rgb + ',1)');
      ramp.addColorStop(0.5, 'rgba(' + rgb + ',' + (steam ? '0.6' : '0.23') + ')');
      ramp.addColorStop(1, 'rgba(' + rgb + ',0)');
      g.fillStyle = ramp;
      g.fillRect(0, 0, 80, 80);
      return img;
    }
    function glow(x, y, r, a, steam) {
      if (a < 0.01) return;
      if (!amber) {
        amber = lightSprite(false);
        vapor = lightSprite(true);
      }
      c.globalAlpha = a;
      c.drawImage(steam ? vapor : amber, x - r, y - r, r * 2, r * 2);
      c.globalAlpha = 1;
    }
    function windows(night, t) {
      for (var i = 0; i < scene.windows.length; i++) {
        var win = scene.windows[i];
        // Stagger lights by sun elevation so each room wakes separately.
        var k = clamp((night - 0.09 - ((i * 13 + win[0] * win[0]) % 17) / 28) * 6);
        if (!k) continue;
        c.globalAlpha = k;
        c.drawImage(win[4], win[0] - win[2] / 2, win[1], win[2], win[3]);
        glow(win[0], win[1] + win[3] / 2, win[2] * 1.9, k * 0.34, false);
      }
      for (var j = 0; j < scene.lamps.length; j++) {
        var lamp = scene.lamps[j],
          flicker = 0.94 + 0.06 * Math.sin(t * 3.2 + j) * Math.sin(4.1 * t + j);
        box(night > 0.22 ? pearl : '#ffbd63', lamp[0] - 1.6, lamp[1] - 1.8, 3.2, 5);
        glow(lamp[0], lamp[1], 21, flicker * (0.2 + 0.57 * night), false);
      }
      c.globalAlpha = 1;
    }
    function snow(ledge, cover, night, originX, originY) {
      var x = ledge[0],
        y = ledge[1],
        dx = ledge[2] - x,
        dy = ledge[3] - y;
      var length = Math.sqrt(dx * dx + dy * dy),
        depth = cover * (ledge[4] || (dy ? 4.8 : 5.5));
      c.save();
      c.translate(x, y);
      c.rotate(Math.atan2(dy, dx));
      var pts = [-1, 1],
        n = Math.ceil(length / 7);
      for (var j = 0; j <= n; j++) {
        var h = 1 + 0.21 * Math.cos(j * 1.94 + x) + 0.18 * Math.sin(j * 0.96 + y);
        pts.push((length * j) / n, -h * depth);
      }
      pts.push(length + 1, 1);
      c.globalAlpha = Math.min(1, cover * 3);
      shape('#90b2c5', pts);
      c.translate(0, -0.2 - depth * 0.24);
      shape('#f2fbff', pts);
      if (night) {
        c.globalAlpha *= night * 0.53;
        shape('#364f7e', pts);
      }
      c.restore();
      // The top snow path survives restore in canvas coordinates. Reuse
      // it under the building transform so shade continues up sloped roofs.
      if (weatherSunShade && c.canvas === canvas) {
        c.save();
        weatherShadePaint(c, 0, originX, originY);
        c.globalAlpha *= Math.min(1, cover * 3);
        c.fill();
        c.restore();
      }
      if (cover > 0.43 && !dy && !ledge.noIcicles) {
        for (var i = 8; i < length; i += 23) {
          var tip = x + i + Math.sin(i) * 6;
          shape('#c7e5eece', [tip - 1.4, y, tip + 1.4, y, tip, y + (cover - 0.4) * (15 + 6 * Math.sin(i * 3))]);
        }
      }
    }
    function dryingYard(x, y, night, wind) {
      var end = bathSilos.siteX > x ? Math.min(244, bathSilos.siteX - x - 22) : 0;
      if (end < 185) end = 0;
      if (end) {
        brace(end, -94, -26, 29);
        brace(end, -86, 17, 21);
        post(end, -141, -64);
        box(ink, end - 6, -72, 12, 6);
        box(copper, end - 5, -71, 10, 2);
        line(beam, 2, [end + 3, -137, end + 4, -102, end, -99]);
        pulley(end, -137);
        span(end - 6, -146, 12, 3);
        if (night > 0) {
          line('rgba(25,35,63,' + (0.4 * night) + ')', 6, [end, -132, end, -72]);
        }
      }
      bathLaundry(c, x, y, wind, night, end);
    }
    // The front room overlooks the road. A guest in either stall is
    // visible from outside, including a glimpse of the newly washed gel.
    function visitors(t) {
      // Warm linen cupboard in the centre window, behind the two panes.
      box(beam, -52, -40, 18, 2);
      box('#b7724b', -52, -40, 18, 0.8);
      for (var n = 0; n < 2; n++) {
        var left = -51 + n * 9.5;
        for (var row = 0; row < 3; row++) {
          var shelf = -29.5 - row * 3.3;
          box('#513536', left - 0.5, shelf - 0.5, 7.5, 3.5);
          box(row === 1 ? '#699f93' : '#e0ba82', left, shelf, 6.5, 2.5);
          box('#ffdd99', left + 4.5, shelf, 1, 2.5);
        }
      }
      // A rolled cloth and a stoppered oil bottle share the upper shelf.
      disc(beam, -48, -43.5, 3.5);
      disc('#f1d49d', -48, -43.5, 2.7);
      disc('#895149', -48, -43.5, 1.1);
      box(beam, -40, -48, 3, 4);
      box('#dc955c', -40, -48, 3, 1.3);
      box(beam, -41.5, -45, 6, 5);
      box('#709f96', -40.5, -44, 4, 3.5);
      box('#ffe9b9', -40, -43.5, 1, 1.5);
      for (var i = 0; i < bathGuests.length; i++) {
        var guest = bathGuests[i],
          slime = guest.s;
        var x = guest.slot ? -13 : -73,
          phase = t * 2.3 + slime.id;
        var y = -36.5 - Math.sin(phase) * 1.3;
        var progress = slime.bathed ? 1 : clamp(slime._bathMorph || 0);
        var color = 'hsl(' + (slime.hue == null ? 155 : slime.hue) + ',' + (9 + progress * 48) + '%,' + (29 + progress * 39) + '%)';
        disc('#272533', x, y, 8);
        disc(color, x, y, 7.3);
        disc('#fff3cd99', x - 3.3, y - 3.3, 1.3);
        if (guest.st === 'soak' || Math.cos(phase * 0.7) > 0.987) box(ink, x - 3, y, 6, 1.3);
        else {
          disc('#fff1ce', x + 1, y, 3.7);
          disc(ink, x + 1 + Math.sin(phase * 0.6) * 1.7, y, 1.8);
        }
        if (guest.st === 'soak') {
          box(ink, x - 5, y - 10, 10, 4);
          box('#fff1d0', x - 4, y - 9, 8, 2.5);
          box('#b05644', x + 1, y - 9, 1, 2.5);
          var crest = Math.sin(phase * 1.8) * 0.85;
          shape('#357786', [x - 9, -26, x - 9, -33, x - 4, -33 + crest,
            x + 4, -33 - crest, x + 9, -33, x + 9, -26]);
          line('#a8e8d9', 1.25, [x - 9, -33, x - 4, -33 + crest, x + 4, -33 - crest, x + 9, -33]);
          line('#81bfbd', 0.8, [x + crest, -30, x + 6 + crest, -30]);
        }
        box('#fff1d259', x - 1.2, y - 3.6, 0.8, 7);
      }
    }
    // A copper slide retracts into the wall. The brass edge marks its
    // position even when the bath is too cold to throw a plume.
    function ventSlide(opening) {
      var x = -110 + 20 * opening, width = -89 - x;
      box(copper, x, -80, width, 12);
      box(gold, x, -80, width, 1);
      box(beam, x, -70, width, 2);
      for (var rib = x + 4; rib < -91; rib += 5) {
        box(beam, rib, -78, 1, 7);
        box(gold, rib + 1, -78, 0.8, 6);
      }
      box(ink, x - 2, -81, 5, 14);
      box(gold, x - 1, -80, 3, 11);
      box(pearl, x - 1, -80, 2.5, 2);
      box(beam, x, -77, 1, 6);
    }
    // Birth times follow the valley clock. Reconstruct just the recent
    // wisps when returning to the street, with no offscreen particle work.
    var wisps = [], lastSteam = -1;
    function steam(x, y, wind, night) {
      var opening = bathVentOpening(), flow = bathVentFlow();
      c.globalAlpha = 1 - night * 0.34;
      ventSlide(opening);
      c.globalAlpha = 1;
      // The brick stacks answer only to hot gas at the end of the flue.
      var stackHeat = clamp((bathThermal.flue[23] / BATH_FLUE_CAPACITY - 25) / 75);
      var t = surfaceWind.age || 0, dt = t - lastSteam;
      if (dt < 0 || dt > 0.35) {
        wisps.length = 0;
        lastSteam = t - 1;
        dt = 1;
      }
      var first = Math.floor(lastSteam * 22) + 1;
      lastSteam = t;
      if (!wisps.length && !flow && !stackHeat) return;
      var push = Math.sqrt(flow), lip = -109 + 7 * opening;
      glow(lip, -74, 5 + 4 * push, 0.34 * push, true);
      for (var j = first; j <= Math.floor(t * 22); j++) {
        var born = j / 22, seed = j * 2.4;
        if (flow > 0.002) {
          wisps.push({ x: lip, y: -74 + 4 * Math.sin(seed),
            v: -55 - 75 * push, born: born, seed: seed, strength: push, vent: true });
        }
        if (stackHeat > 0.01 && j % 2 === 0) {
          var side = Math.sin(born * 23) > 0.5;
          wisps.push({ x: side ? 78 : 57, y: side ? -201 : -217,
            v: wind * 0.06, born: born, seed: seed, strength: stackHeat, vent: false });
        }
      }
      for (var i = wisps.length - 1; i >= 0; i--) {
        var w = wisps[i];
        var life = t - w.born, age = life / (w.vent ? 1.95 : 2.2);
        if (age >= 1) {
          wisps.splice(i, 1);
          continue;
        }
        var step = Math.min(dt, life), drag = w.vent ? 3.1 : 1.65;
        var air = wind, lift = 44 - 20 * age + 6 * Math.cos(w.seed);
        if (w.vent) {
          // The jet leaves sideways. A headwind turns up the wall, while
          // a following wind or the rig's air hose can carry it away.
          p4AirAt(x + w.x, y + w.y);
          var fan = 430 * p4FanForce(x + w.x, y + w.y);
          air = wind * 0.28 + p4AirX * 0.24 + fan * p4Fan.dx;
          var blocked = Math.max(0, air) * clamp((w.x + 162) / 38) * clamp((w.y + 191) / 45);
          air -= blocked;
          lift = 30 + 39 * w.strength + blocked * 0.27 - p4AirY * 0.26 - fan * p4Fan.dy;
        }
        // Integrate drag analytically so a gust bends older wisps gradually.
        var relax = 1 - Math.exp(-drag * step);
        w.x += (air + 14 * Math.sin(w.seed + t * 2)) * step + (w.v - air) * relax / drag;
        w.v += (air - w.v) * relax;
        w.y -= lift * step;
        var r = 7 + age * 31;
        var a = (0.5 - 0.12 * night) * w.strength * (1 - age) * (1 - age);
        if (w.vent) {
          // Nearby parcels gather in rolls and then thin into filaments.
          var roll = Math.sin(7.3 * w.born + 1.4 * Math.cos(t * 2.1) + age * 3);
          r *= (0.63 + 0.67 * w.strength) * (0.94 + 0.15 * roll);
          a *= (0.87 + 0.23 * roll) * clamp(life * 16);
          // Smaller curls roll off the edges as the plume mixes with cold air.
          var turn = w.born * 11 + life * 4.7;
          glow(w.x + Math.cos(turn) * r * 0.86, w.y + Math.sin(turn) * r * 0.65, r * 0.57, a * 0.74, true);
        }
        glow(w.x, w.y, r, a, true);
      }
    }
    function bake(id, w, h, paint, spanWidth, closed) {
      var sprite = document.createElement('canvas'),
        shade = document.createElement('canvas');
      shade.width = sprite.width = 2 * w;
      shade.height = sprite.height = 2 * h;
      scene = { sprite: sprite, shade: shade, closed: closed, windows: [], lamps: [], ledges: [], origin: w / 2 };
      c = sprite.getContext('2d');
      c.scale(2, 2);
      c.translate(scene.origin, h - 2);
      c.lineJoin = 'round';
      paint(spanWidth);
      c = shade.getContext('2d');
      c.drawImage(sprite, 0, 0);
      c.globalCompositeOperation = 'source-in';
      box('#142543', 0, 0, 2 * w, 2 * h);
      cache[id] = scene;
    }
    function draw(id, x, y, w, h, paint, night, spanWidth) {
      var reach = id === 'bath' ? 310 : 20;
      if (
        (x + w / 2 + reach < cam.x || x - w / 2 - reach > cam.x + screenW || y + 2 < cam.y || y - h - 100 > cam.y + screenH)
      )
        return;
      scene = cache[id];
      // Rebuild on reopening or save change, including the cached shadows.
      var closed = (id === 'bath' || id === 'tanks' || id === 'bridge' || id === 'span') && !bathsOpenForTrade();
      if (!scene || scene.closed !== closed || scene.sprite.width !== 2 * w) bake(id, w, h, paint, spanWidth, closed);
      c = ctx;
      c.save();
      c.translate(x, y);
      var t = performance.now() / 1000;
      var wind = typeof p4WindSpeed === 'function' ? p4WindSpeed() : 0;
      var cover = typeof p4SnowCover === 'function' ? p4SnowCover() : 0;
      var exterior = weatherShadeStructure(scene, scene.sprite, x - scene.origin, y + 2 - h, w, h);
      c.drawImage(exterior, -scene.origin, 2 - h, w, h);
      if (night > 0) {
        c.globalAlpha = night * 0.38;
        c.drawImage(scene.shade, -scene.origin, 2 - h, w, h);
        c.globalAlpha = 1;
      }
      if (!closed) windows(night, t);
      if (id === 'bath' && !closed) {
        visitors(t);
        steam(x, y, wind, night);
      }
      if (id === 'tanks' && !closed) valves();
      if (cover > 0.03) for (var j = 0; j < scene.ledges.length; j++) snow(scene.ledges[j], cover, night, x, y);
      if (id === 'bath') dryingYard(x, y, night, wind);
      c.restore();
    }
    // Weather stays live over the older shop and pump sprites even when
    // their canvases are reused between animation frames.
    // The plate projects above the eaves. Keep the lettering clear.
    var signLedge = [-49, -SHOP_AWNING - 6, 49, -SHOP_AWNING - 6, 1.8];
    signLedge.noIcicles = true;
    var shopLedges = [
      [-63, -SHOP_HEIGHT, 63, -SHOP_HEIGHT, 4],
      [-69, -SHOP_AWNING, -49, -SHOP_AWNING, 2.7],
      signLedge,
      [49, -SHOP_AWNING, 69, -SHOP_AWNING, 2.7]
    ];
    var pumpLedges = [
      [-80, -PUMP_CANOPY, -47, -PUMP_CANOPY],
      [-46, -PUMP_CANOPY - 18, 46, -PUMP_CANOPY - 18, 3],
      [47, -PUMP_CANOPY, 80, -PUMP_CANOPY]
    ];
    function dusting(x, y, ledges) {
      if (x + 85 < cam.x || x - 85 > cam.x + screenW || y < cam.y || y - SHOP_HEIGHT - 12 > cam.y + screenH) return;
      var cover = p4SnowCover();
      if (cover <= 0.03) return;
      var night = bathNightK();
      c = ctx;
      c.save();
      c.translate(x, y);
      for (var i = 0; i < ledges.length; i++) snow(ledges[i], cover, night, x, y);
      c.restore();
    }
    function bridge(width) {
      c.translate(-width / 2, 0);
      aqueduct(width);
      for (var i = 0; i < scene.lamps.length; i++) scene.lamps[i][0] -= width / 2;
      scene.ledges[0][0] -= width / 2;
      scene.ledges[0][2] -= width / 2;
    }
    return {
      foundation: foundation,
      street: street,
      shopSnow: function (x, y) { dusting(x, y, shopLedges); },
      pumpSnow: function (x, y) { dusting(x, y, pumpLedges); },
      bath: function (x, y) {
        draw('bath', x, y, 230, 229, lodge, bathNightK());
      },
      silos: function (x, y, source) {
        var start = source + 12, end = x + 1, night = bathNightK();
        // An older seed may have placed the tanks unusually far away.
        // Split only long crossings to bound the cached canvas dimensions.
        var sections = Math.ceil((end - start) / 960);
        for (var i = 0; i < sections; i++) {
          var width = Math.round((end - start) / (sections - i));
          var key = i === sections - 1 ? 'bridge' : 'span';
          draw(key, start + width / 2, y, width + 12, 80, bridge, night, width);
          start += width;
        }
        draw('tanks', x + 104, y, 234, 166, waterworks, night);
      }
    };
  })();
