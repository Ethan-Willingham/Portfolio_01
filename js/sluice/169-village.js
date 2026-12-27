  // Hollow Creek • the buildings share a timber frame, ironwork and standing
  // seam copper roofs. All coordinates are local to the foot of a building.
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
    function placard(x, y, w, text, size) {
      var h = size + 9;
      scene.sign = [x - w / 2, y, w, h];
      box(ink, x - w / 2 - 2, y - 2, w + 4, h + 5);
      box('#c7834b', x - w / 2, y, w, h);
      box('#28202a', x - w / 2 + 1, y + 1, w - 2, h - 2);
      box(spruce, x - w / 2 + 2, y + 2, w - 4, h - 4);
      for (var sign = -1; sign <= 1; sign += 2) {
        var a = x + sign * (w / 2 - 6),
          b = y + h / 2;
        shape(gold, [a, b - 3, a + 2, b, a, b + 3, a - 2, b]);
      }
      c.font = 'bold ' + size + 'px "Commit Mono", monospace';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillStyle = pearl;
      c.fillText(text, x, y + h / 2 + 0.4, w - 20);
    }
    function lantern(x, y) {
      line(ink, 1.5, [x, y - 8, x, y + 6]);
      box(ink, x - 4, y - 4, 8, 10);
      box('#b45836', x - 3, y - 3, 6, 8);
      box('#ffb256', x - 2, y - 2, 4, 6);
      shape(ink, [x - 5, y - 3, x - 2, y - 6, x + 2, y - 6, x + 5, y - 3]);
      box(gold, x - 3, y - 5, 5, 1);
      box(ink, x - 2, y + 6, 4, 2);
      scene.lamps.push([x, y]);
    }
    function panes(x, y, w, h, lit) {
      var light = c.createLinearGradient(0, y, 0, y + h);
      light.addColorStop(0, lit ? '#fff6b3' : '#336070');
      light.addColorStop(1, lit ? '#ff9a39' : '#1e303e');
      c.beginPath();
      c.arc(x, y + w / 2, w / 2, Math.PI, 2 * Math.PI);
      c.lineTo(x + w / 2, y + h);
      c.lineTo(x - w / 2, y + h);
      c.fillStyle = light;
      c.fill();
      if (!lit) {
        line('#bbe1db55', 1.5, [x - w * 0.33, y + w * 0.62, x + w * 0.08, y + w * 0.12]);
        box('#cc783d', x - w * 0.35, y + h - 4, w * 0.2, 3);
      }
      box(beam, x - 0.85, y, 1.7, h);
      box(beam, x - w / 2, y + w / 2, w, 1.7);
      if (h - w / 2 > 10) box(beam, x - w / 2, y + h * 0.68, w, 1.5);
    }
    function windowFrame(x, y, w, h) {
      for (var i = 3; i > 0; i--) {
        var color = [null, beam, '#f1b870', ink][i];
        disc(color, x, y + w / 2, w / 2 + i);
        box(color, x - w / 2 - i, y + w / 2, w + i * 2, h - w / 2);
      }
      span(x - w / 2 - 4, y + h, w + 8, 3);
      panes(x, y, w, h, false);
      // Bake lit glass once as well. A small separate sprite per opening
      // keeps the mullions aligned while allowing staggered lights.
      var front = c,
        glass = document.createElement('canvas');
      glass.width = w * 2;
      glass.height = h * 2;
      c = glass.getContext('2d');
      c.scale(2, 2);
      panes(w / 2, 0, w, h, true);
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
    function pole(x, y) {
      box(ink, x - 1.5, y - 27, 3, 34);
      box(copper, x - 1, y - 27, 1, 30);
      disc(ink, x, y - 27, 3.5);
      disc(gold, x, y - 27, 2.4);
      scene.flag = [x, y - 23];
    }
    function lodge() {
      // Tall chimney sits behind the main pitch. The steam crest on the
      // front gable can still be seen when the drying rail fills with snow.
      stack(57, -217, 69);
      stack(78, -201, 56);
      timber(-95, -155, 190, 150);
      stone(-99, 198, 11);
      eave(-107, -155, 214, 28, -68, 10);
      gable(-29, -155, 136, 54);
      disc(ink, -29, -174, 19);
      disc(gold, -29, -174, 17);
      disc(spruce, -29, -174, 15.5);
      c.lineWidth = 1.8;
      c.strokeStyle = pearl;
      c.beginPath();
      c.ellipse(-29, -173, 10, 7, 0, 0.13, Math.PI - 0.13);
      c.stroke();
      for (var j = -1; j <= 1; j++) {
        var x = -29 + j * 5;
        c.beginPath();
        c.moveTo(x, -173);
        c.bezierCurveTo(x + 4, -177, x - 3, -179, x + 1, -184);
        c.stroke();
      }
      post(9, -150, -12);
      for (var i = 0; i < 6; i++) windowFrame(-76 + 30 * i, -144, 16, 21);
      // A balcony with carved balusters and a rack of fresh towels.
      span(-102, -107, 204, 6);
      for (var a = -96; a <= 96; a += 8) {
        box(beam, a - 2, -120, 4, 14);
        box(copper, a - 1.5, -118, 2, 10);
        box(gold, a - 1.5, -115, 3, 3);
      }
      span(-103, -122, 206, 3);
      eave(-109, -95, 218, 10);
      brace(-90, -55, 26, -34);
      brace(90, -55, -26, -34);
      for (var n = 0; n < 3; n++) windowFrame(-73 + n * 30, -61, 18, 35);
      // The live curtain occupies [20,64] by [-80,0].
      post(16, -89, 0);
      post(68, -89, 0);
      span(12, -87, 60, 6);
      placard(-44, -90, 90, 'B A T H S', 12);
      lantern(5, -76);
      lantern(80, -76);
      lantern(-102, -80);
      lantern(102, -80);
      barrel(86, -23, 18, 22);
      post(-77, -12, 0);
      post(-38, -12, 0);
      span(-85, -14, 55, 4);
      // Three neatly rolled towels on the slatted bench.
      for (var r = 0; r < 3; r++) {
        box(ink, -49, -18 - r * 3, 14, 4);
        box(r === 1 ? '#8dd3cd' : '#efd7a3', -48, -18 - r * 3, 12, 3);
      }
    }
    function outfitter() {
      timber(-46, -76, 92, 69);
      gable(0, -75, 107, 39);
      pole(0, -122);
      eave(-55, -43, 110, 7, null, null, 2.6);
      stone(-49, 98, 8);
      windowFrame(-29, -33, 16, 20);
      windowFrame(29, -33, 16, 20);
      disc(ink, 0, -88, 12);
      disc(gold, 0, -88, 10);
      disc(spruce, 0, -88, 8.8);
      for (var d = -1; d <= 1; d += 2) {
        line(copper, 2, [-5 * d, -83, 3 * d, -91]);
        line(pearl, 2, [d, -94, 6 * d, -89]);
      }
      placard(0, -74, 86, 'OUTFITTER', 11);
      barrel(-53, -17, 15, 16);
      barrel(-66, -13, 12, 12);
      lantern(-48, -32);
      lantern(48, -32);
    }
    function fuel() {
      brace(-69, -33, 24, -24);
      brace(69, -33, -24, -24);
      eave(-82, -60, 164, 11, -56, 56);
      gable(0, -70, 109, 21);
      placard(0, -76, 111, 'REFUEL · DEPOSIT', 9);
      lantern(-73, -47);
      lantern(73, -47);
    }
    function mill() {
      timber(-46, -168, 79, 161);
      stone(-50, 87, 9);
      post(-45, -172, -5);
      post(31, -172, -5);
      span(-46, -109, 81, 6);
      timber(10, -101, 96, 92);
      stone(8, 100, 8);
      eave(5, -99, 106, 10);
      gable(-7, -178, 90, 36);
      pole(-7, -222);
      span(-55, -179, 106, 9);
      placard(-7, -177, 70, 'SLUICE', 12);
      brace(30, -126, 13, -17);
      span(29, -142, 16, 4);
      windowFrame(-29, -144, 12, 24);
      windowFrame(5, -144, 12, 24);
      // Brass ventilation grille above the feed hopper.
      disc(ink, -7, -191, 8);
      disc(gold, -7, -191, 6.5);
      disc(roof, -7, -191, 5);
      for (var k = -1; k <= 1; k++) box(ink, -10, -191.5 + k * 2.6, 6, 1.3);
      lantern(-48, -156);
      windowFrame(-27, -90, 14, 24);
      // Raised delivery door and iron hinges under the water line.
      box(ink, -43, -54, 32, 44);
      for (var j = 0; j < 6; j++) box(j < 3 ? '#65382e' : '#7b4537', -41 + j * 4.8, -51, 4.25, 38);
      for (var d = -1; d <= 1; d += 2) {
        line(ink, 2.5, [-27 + d * 12, -46, -27 + d * 3, -19]);
        disc(gold, -27 + d * 3, -34, 1.3);
      }
      span(-45, -55, 38, 4);
      lantern(-46, -43);
      barrel(-52, -16, 13, 15);
      paintSluiceFlume(c);
    }
    function waterworks() {
      stone(-104, 208, 9);
      // Three cedar-stave vats, fed from above. Each has its own sight
      // glass and outlet valve connected to the return line at the base.
      for (var i = -1; i <= 1; i++) {
        var x = i * 64;
        post(x - 20, -56, -7);
        post(x + 20, -56, -7);
        box(ink, x - 8, -118, 16, 26);
        box(copper, x - 6, -118, 12, 26);
        barrel(x, -97, 53, 66);
        box(ink, x - 27, -101, 54, 6);
        box(roof, x - 26, -100, 52, 4);
        box(edge, x - 25, -100, 50, 1);
        box(ink, x + 8, -87, 12, 46);
        box(gold, x + 9, -86, 10, 44);
        box('#162432', x + 10, -85, 8, 42);
        for (var j = 1; j <= 3; j++) box(pearl, x + 19, -85 + j * 10, 3, 1);
        // Little enamel number medallion.
        disc(ink, x - 8, -65, 11);
        disc(gold, x - 8, -65, 9.5);
        disc(spruce, x - 8, -65, 8.5);
        for (var k = 0; k < i + 2; k++) box(pearl, x - 9 + 4 * k - 2 * (i + 1), -69, 2, 8);
        box(ink, x - 5, -31, 10, 18);
        box(copper, x - 3, -31, 6, 18);
        disc(ink, x, -30, 8);
        disc(spruce, x, -30, 6);
      }
      post(-99, -115, -8);
      post(99, -115, -8);
      span(-97, -107, 194, 5);
      eave(-111, -113, 222, 14, -42, 42);
      gable(0, -125, 84, 24);
      placard(0, -128, 86, 'WATERWORKS', 10);
      lantern(-97, -90);
      lantern(97, -90);
      pipe([-107, -62, -90, -62, -90, -17, 66, -17]);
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
      draw('rail', home + 85, y, 76, 30, fence, night, 66);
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
    function snow(ledge, cover, night) {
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
      if (cover > 0.43 && !dy) {
        for (var i = 8; i < length; i += 23) {
          var tip = x + i + Math.sin(i) * 6;
          shape('#c7e5eece', [tip - 1.4, y, tip + 1.4, y, tip, y + (cover - 0.4) * (15 + 6 * Math.sin(i * 3))]);
        }
      }
    }
    function pennant(pole, t, wind) {
      t += pole[1] * 0.031;
      var speed = Math.min(1, Math.abs(wind) / 90),
        dir = wind < 0 ? -1 : 1;
      var top = [],
        bottom = [];
      for (var i = 0; i <= 8; i++) {
        var k = i / 8,
          x = pole[0] + dir * (8 + 22 * speed) * k;
        var y = pole[1] + k * (15 - 14 * speed) + (1 + speed * 3) * Math.sin(6 * k - 5 * t) * k;
        top.push(x, y);
        bottom.unshift(x, y + 10 - 7 * k);
      }
      shape('#ae3b29', top.concat(bottom));
      line('#f19b4a', 1.2, top);
      line('#ffdfa2', 2, [top[4], top[5], bottom[12], bottom[13]]);
    }
    function towels(t, wind) {
      var colors = ['#dfcfad', '#7dd4c0', '#f8e5bd', '#dc8458'];
      for (var j = 0; j < 4; j++) {
        var x = -84 + j * 17 + (j > 1 ? 78 : 0),
          end = -101 - (j % 2) * 4;
        var lean = wind / 27 + Math.sin(t * 2.6 + j) * Math.min(Math.abs(wind) / 80, 2);
        shape('#492736', [x, -122, x + 14, -122, x + lean + 14, end + 1, x + lean, end + 1]);
        shape(colors[j], [x, -122, x + 13, -122, x + lean + 13, end, x + lean, end]);
        line('#83433dba', 1.2, [x + lean, end - 3, x + lean + 13, end - 3]);
        box('#fff4d080', x, -122, 13, 1.5);
        line('#47213633', 2, [x + 2, -120, x + lean + 2, end - 0.5]);
        line('#fff4d077', 1.2, [x + 6, -120, x + lean + 6, end - 0.5]);
      }
    }
    // The front room overlooks the road. A guest in either stall is
    // visible from outside, including a glimpse of the newly washed gel.
    function visitors(t) {
      for (var i = 0; i < bathGuests.length; i++) {
        var guest = bathGuests[i],
          slime = guest.s;
        var x = guest.slot ? -13 : -73,
          phase = t * 2.3 + slime.id;
        var y = -36.5 - Math.sin(phase) * 1.3;
        var color = slime.bathed ? 'hsl(' + (slime.hue || 155) + ',52%,67%)' : '#504452';
        disc('#272533', x, y, 8);
        disc(color, x, y, 7.3);
        disc('#fff3cd99', x - 3.3, y - 3.3, 1.3);
        if (Math.cos(phase * 0.7) > 0.987) box(ink, x - 3, y, 6, 1.3);
        else {
          disc('#fff1ce', x + 1, y, 3.7);
          disc(ink, x + 1 + Math.sin(phase * 0.6) * 1.7, y, 1.8);
        }
        box('#fff1d259', x - 1.2, y - 3.6, 0.8, 7);
      }
    }
    // Use the actual surface wind. Parcels relax towards the current gust
    // individually, so older steam keeps its momentum across a reversal.
    var wisps = [],
      lastSteam = 0,
      steamTick = 0;
    function steam(t, wind, night) {
      var dt = Math.max(0, Math.min(t - lastSteam, 0.08));
      lastSteam = t;
      steamTick += dt;
      while (steamTick >= 0.09) {
        steamTick -= 0.09;
        var side = Math.sin(t * 23) > 0.5;
        wisps.push({ x: side ? 78 : 57, y: side ? -201 : -217, v: wind * 0.06, life: 0, seed: t * 12 });
      }
      for (var i = wisps.length - 1; i >= 0; i--) {
        var w = wisps[i];
        w.life += dt;
        var age = w.life / 2.2;
        if (age >= 1) {
          wisps.splice(i, 1);
          continue;
        }
        w.v += (wind - w.v) * dt * 1.65;
        w.x += (w.v + 14 * Math.sin(w.seed + t * 2)) * dt;
        w.y -= (44 - 20 * age + 6 * Math.cos(w.seed)) * dt;
        var r = 7 + age * 31;
        glow(w.x, w.y, r, (0.5 - 0.12 * night) * (1 - age) * (1 - age), true);
      }
    }
    function bake(id, w, h, paint, spanWidth) {
      var sprite = document.createElement('canvas'),
        shade = document.createElement('canvas');
      shade.width = sprite.width = 2 * w;
      shade.height = sprite.height = 2 * h;
      // The mill extends to the right of its origin over the full flume.
      scene = { sprite: sprite, shade: shade, windows: [], lamps: [], ledges: [], origin: id === 'mill' ? 76 : w / 2 };
      c = sprite.getContext('2d');
      c.scale(2, 2);
      c.translate(scene.origin, h - 2);
      c.lineJoin = 'round';
      paint(spanWidth);
      c = shade.getContext('2d');
      c.drawImage(sprite, 0, 0);
      c.globalCompositeOperation = 'source-in';
      box('#142543', 0, 0, 2 * w, 2 * h);
      if (scene.sign) {
        // Backlit names stay readable after sunset.
        var sign = scene.sign;
        c.clearRect(2 * (scene.origin + sign[0]), 2 * (h - 2 + sign[1]), 2 * sign[2], 2 * sign[3]);
      }
      cache[id] = scene;
    }
    function draw(id, x, y, w, h, paint, night, spanWidth) {
      // Station and mill are also painted in the camera-independent atlas.
      var reach = id === 'bath' ? 310 : 20;
      if (
        id !== 'mill' &&
        id !== 'shop' &&
        (x + w / 2 + reach < cam.x || x - w / 2 - reach > cam.x + screenW || y + 2 < cam.y || y - h - 100 > cam.y + screenH)
      )
        return;
      scene = cache[id];
      if (!scene || scene.sprite.width !== 2 * w) bake(id, w, h, paint, spanWidth);
      c = ctx;
      c.save();
      c.translate(x, y);
      var t = performance.now() / 1000;
      var wind = typeof p4WindSpeed === 'function' ? p4WindSpeed() : 0;
      var cover = typeof p4SnowCover === 'function' ? p4SnowCover() : 0;
      c.drawImage(scene.sprite, -scene.origin, 2 - h, w, h);
      if (night > 0) {
        c.globalAlpha = night * 0.38;
        c.drawImage(scene.shade, -scene.origin, 2 - h, w, h);
        c.globalAlpha = 1;
      }
      windows(night, t);
      if (scene.flag) pennant(scene.flag, t, wind);
      if (id === 'bath') {
        visitors(t);
        steam(t, wind, night);
      }
      if (id === 'tanks') valves();
      if (cover > 0.03) for (var j = 0; j < scene.ledges.length; j++) snow(scene.ledges[j], cover, night);
      if (id === 'bath') towels(t, wind);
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
      station: function (x, y) {
        draw('shop', x, y, 146, 158, outfitter, bathNightK());
      },
      depot: function (x, y) {
        draw('fuel', x, y, 178, 108, fuel, bathNightK());
      },
      bath: function (x, y) {
        draw('bath', x, y, 230, 229, lodge, bathNightK());
      },
      mill: function (x, y) {
        draw('mill', x, y, 372, 258, mill, bathNightK());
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
