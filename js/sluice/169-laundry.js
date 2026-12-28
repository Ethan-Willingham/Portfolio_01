  // Two drying racks on the bathhouse. A towel hangs from two fixed pegs
  // or folds over the rail. Its six strips turn under gravity, local air
  // pressure and their neighbours' bending forces. The hems can lag a gust.
  var bathLaundry = (function () {
    var steps = 6, lastAge = -1, lag = 0, tick = 1 / 90;
    var flax = '#ffe5b7', madder = '#bf4c38', sea = '#4ba99f', indigo = '#3b627b';
    function cloth(x, width, length, body, stripe, weight) {
      return { x:x, width:width, length:length, body:body, stripe:stripe, weight:weight,
        angle:new Float32Array(steps), omega:new Float32Array(steps),
        dx:new Float32Array(steps + 1), dy:new Float32Array(steps + 1) };
    }
    var balcony = [
      cloth(-83, 19, 27, flax, madder, 1.32),
      cloth(-62, 14, 19, sea, flax, 0.96),
      cloth(-31, 20, 31, '#f8efd8', indigo, 1.2),
      cloth(-10, 12, 16, '#e49d56', '#953627', 0.9),
      cloth(57, 18, 27, madder, flax, 1.28),
      cloth(77, 12, 22, flax, sea, 1.02)
    ];
    var line = [
      cloth(0.14, 17, 31, sea, '#ffe6a4', 1.05),
      cloth(0.30, 20, 38, '#fff0cd', madder, 1.26),
      cloth(0.49, 13, 22, '#e37f48', flax, 0.82),
      cloth(0.68, 22, 35, '#9bd6ce', indigo, 1.08),
      cloth(0.855, 17, 26, flax, madder, 0.93)
    ];

    function bend(towel, x, y, outside, count, wind) {
      var a = towel.angle, v = towel.omega;
      var px = x + towel.dx[3], py = y + towel.dy[3];
      var fan = p4FanForce(px, py);
      p4AirAt(px, py);
      var exposure = outside ? 1 : 0.57;
      var air = (0.65 * wind + 0.35 * p4AirX) * exposure;
      var push = air + fan * p4Fan.dx * 1150;
      var gravity = 139 * towel.weight + p4AirY * 0.35 + fan * p4Fan.dy * 960;
      // A direct blast from below flips a hem to the lee side.
      var lift = Math.max(0, -gravity);
      push += lift * (air < 0 ? -0.77 : 0.77);
      gravity = Math.max(34, gravity);
      var gust = surfaceWind.flutter * 1.7 - x * 0.039;
      for (var n = 0; n < count; n++) {
        for (var j = 0; j < steps; j++) {
          var u = (j + 1) / steps;
          var ripple = Math.sin(gust - u * 4.2) * (Math.abs(air) * 0.31 + fan * 90);
          var torque = (push * (0.22 + u) + ripple * u) * Math.cos(a[j]) - gravity * Math.sin(a[j]);
          var prev = j ? a[j - 1] : 0;
          var next = j === steps - 1 ? a[j] : a[j + 1];
          var flex = (prev - a[j]) * 172 + (next - a[j]) * 70;
          v[j] += tick * (torque * 0.68 / towel.weight + flex - 8.6 * v[j]);
        }
        for (var k = 0; k < steps; k++) {
          a[k] = Math.max(-1.58, Math.min(1.58, a[k] + v[k] * tick));
        }
      }
      for (var i = 0; i < steps; i++) {
        towel.dx[i + 1] = towel.dx[i] + Math.sin(a[i]) * towel.length / steps;
        towel.dy[i + 1] = towel.dy[i] + Math.cos(a[i]) * towel.length / steps;
      }
    }

    // Trace the edges and folds on the same moving spine. Narrower folds
    // on the back face keep the handwoven stripes attached through a turn.
    function fabric(g, t, x, y, slope, pinned, night) {
      g.save();
      g.translate(x, y);
      var width = t.width;
      function point(i, side, start) {
        var f = i / steps;
        var curve = f * Math.sin(3 * f + t.angle[Math.max(0, i - 1)]) * 1.1;
        var px = t.dx[i] + side * (width + curve);
        var py = t.dy[i] + side * (slope * width * (1 - f) - f * 3 * Math.sin(t.angle[Math.max(0, i - 1)]));
        // Leave the two top corners fixed and let the bottom edge belly.
        py += f * f * (1 - 4 * side * side) * 1.15;
        if (start) g.moveTo(px, py);
        else g.lineTo(px, py);
      }
      function band(from, to, col, outline) {
        g.beginPath();
        for (var i = 0; i <= steps; i++) point(i, from, !i);
        if (to - from > 0.5) {
          point(steps, -0.25); point(steps, 0); point(steps, 0.25);
        }
        for (var j = steps; j >= 0; j--) point(j, to);
        g.closePath();
        if (outline) {
          g.lineWidth = 2.3; g.strokeStyle = '#30212c'; g.stroke();
        }
        g.fillStyle = col; g.fill();
      }
      function weft(i, color, size) {
        g.beginPath(); point(i, -0.5, true); point(i, -0.25); point(i, 0); point(i, 0.25); point(i, 0.5);
        g.strokeStyle = color; g.lineWidth = size; g.stroke();
      }
      band(-0.5, 0.5, t.body, true);
      weft(steps - 1, t.stripe, t.length > 24 ? 2.1 : 1.4);
      weft(steps, t.stripe, 1);
      weft(0, '#fff5cd', 1.4);
      band(-0.47, -0.34, '#78332540');
      band(-0.29, -0.20, '#fff7df63');
      band(0.06, 0.15, '#57243d25');
      band(0.29, 0.4, '#fff5d748');
      if (night) {
        g.globalAlpha = 0.39 * night;
        band(-0.5, 0.5, '#21355c');
        g.globalAlpha = 1;
      }
      if (pinned) {
        for (var s = -1; s <= 1; s += 2) {
          var peg = s * (width / 2 - 2);
          g.fillStyle = '#32202a'; g.fillRect(peg - 1.4, slope * peg - 3, 2.8, 6);
          g.fillStyle = '#d59b58'; g.fillRect(peg - 0.8, slope * peg - 2.4, 1.4, 4.5);
        }
      }
      g.restore();
    }

    function draw(g, origin, ground, wind, night, end) {
      var age = surfaceWind.age || 0;
      if (age < lastAge || age - lastAge > 0.35) {
        lag = 0;
        for (var k = 0; k < balcony.length + line.length; k++) {
          var t = k < balcony.length ? balcony[k] : line[k - balcony.length];
          t.omega.fill(0);
          t.angle.fill(Math.atan2(wind * (k < balcony.length ? 0.3 : 0.55), 139 * t.weight));
        }
      }
      lag += Math.min(0.08, Math.max(0, age - lastAge));
      lastAge = age;
      var count = Math.floor(lag / tick);
      lag -= count * tick;
      g.save();
      g.lineJoin = 'round';
      for (var i = 0; i < balcony.length; i++) {
        var towel = balcony[i];
        bend(towel, origin + towel.x, ground - 122, false, count, wind);
        fabric(g, towel, towel.x, -122, 0, false, night);
      }
      if (end > 0) {
        var span = end - 96;
        var sag = 12 - 4 * Math.min(1, Math.abs(wind) / 210);
        function height(f) { return -152 + f * 15 + 4 * sag * f * (1 - f); }
        g.beginPath();
        g.moveTo(96, -152);
        g.quadraticCurveTo(96 + span / 2, -144.5 + sag * 2, end, -137);
        g.lineWidth = 2.4; g.strokeStyle = '#322534'; g.stroke();
        g.lineWidth = 0.85; g.strokeStyle = '#dca362'; g.stroke();
        var skip = span < 120;
        for (var j = 0; j < line.length; j++) {
          if (skip && j % 2) continue;
          var sheet = line[j], f = sheet.x, x = 96 + f * span, y = height(f);
          bend(sheet, origin + x, ground + y, true, count, wind);
          fabric(g, sheet, x, y, (15 + 4 * sag * (1 - 2 * f)) / span, true, night);
        }
      }
      g.restore();
    }
    return draw;
  })();
