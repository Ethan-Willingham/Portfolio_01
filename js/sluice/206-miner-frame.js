  // Shoes are spaced around the pitch line of each belt. The base of
  // every belt stays on the same ground plane as the starter's rollers.
  var minerBelts = [
    { heel: 4.4, run: 13.2, radius: 3.13, links: 24, wheels: [4.2, 7.6, 11, 14.4, 17.8] },
    { heel: 3.58, run: 13.9, radius: 3.39, links: 25, wheels: [3.58, 7.89, 11.14, 14.38, 17.87] },
    { heel: 2.85, run: 14.2, radius: 4, links: 26, wheels: [2.85, 8.1, 12.2, 17.05] }
  ];

  function drawPlayerTracks(g, tracks, dir, grad) {
    var h = grad.finish.tier,
      reinforced = h >= 2,
      heavy = h >= 4;
    var belt = minerBelts[heavy ? 2 : reinforced ? 1 : 0];
    var x0 = belt.heel,
      run = belt.run,
      radius = belt.radius,
      y0 = 25.16 - radius;
    var arc = Math.PI * radius,
      loop = 2 * (run + arc),
      pitch = loop / belt.links;
    var edge = '#101819',
      side = '#384646';
    function box(x, y, w, l, r, c) {
      g.fillStyle = c;
      roundRect(g, x, y, w, l, r, true);
    }
    function disc(x, y, r, c) {
      g.fillStyle = c;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
    g.save();
    var skin = radius + 0.66;
    box(x0 - skin, y0 - skin, run + 2 * skin, 2 * skin, skin, edge);
    box(x0 - skin + 1, y0 - skin + 1, run + 2 * skin - 2, 2 * skin - 2, skin - 1, side);
    box(x0 - skin + 1.48, y0 - skin + 1.48, run + 2 * skin - 2.96, 2 * skin - 2.96, skin - 1.48, '#202a2b');

    // The cab has already been mirrored. Bring world travel into its
    // local frame. Fade the gaps at speed to avoid strobing on small screens.
    var t = tracks.travel * dir,
      phase = ((t % loop) + loop) % loop;
    var detail = 1 / (1 + Math.pow(Math.abs(tracks.frameTravel) / 1.65, 2));
    var alpha = g.globalAlpha;
    var width = pitch * (1 - 0.26 * detail);
    for (var j = 0; j < belt.links; j++) {
      var m = (j * pitch + phase) % loop,
        x,
        y,
        q;
      if (m < run) {
        x = m;
        y = -radius;
        q = 0;
      } else if (m < run + arc) {
        q = (m - run) / radius;
        x = run + radius * Math.sin(q);
        y = -radius * Math.cos(q);
      } else if (m < run * 2 + arc) {
        x = 2 * run + arc - m;
        y = radius;
        q = Math.PI;
      } else {
        q = Math.PI + (m - 2 * run - arc) / radius;
        x = radius * Math.sin(q);
        y = -radius * Math.cos(q);
      }
      g.save();
      g.translate(x + x0, y + y0);
      g.rotate(q);
      g.fillStyle = edge;
      g.fillRect(-pitch / 2, -0.63, pitch, 1.24);
      box(-width / 2, -0.41, width, h >= 3 ? 0.66 : 0.57, 0.14, y > 2 ? '#4b5554' : '#65716d');
      g.restore();
    }
    for (var i = 0; i < belt.wheels.length; i++) {
      var drive = reinforced && i === 0,
        outer = i === 0 || i === belt.wheels.length - 1;
      x = belt.wheels[i];
      y = drive ? y0 : outer ? (heavy ? 21.5 : 22) : 22.37;
      var r = drive
        ? heavy
          ? 3.45
          : 2.78
        : outer
          ? heavy
            ? 2.72
            : reinforced
              ? 1.99
              : 1.82
          : heavy
            ? 1.98
            : 1.55;
      disc(x, y, r + 0.12, '#101617');
      disc(x, y - 0.09, r - 0.37, drive ? '#c4a477' : '#626f69');
      disc(x, y + 0.14, r - 0.44, drive ? '#674430' : '#303739');
      var big = outer && heavy;
      if (drive || big) {
        disc(x, y, r - 0.93, drive ? (heavy ? '#c67d45' : '#aa7040') : '#242a2c');
        g.globalAlpha = alpha * detail;
        var holes = heavy ? 6 : 5;
        for (var k = 0; k < holes; k++) {
          var u = (k * Math.PI * 2) / holes + t / r;
          disc(x + (r - 1.2) * Math.cos(u), y + (r - 1.2) * Math.sin(u), heavy ? 0.35 : 0.28, edge);
        }
        g.globalAlpha = alpha;
      }
      disc(x, y, drive && heavy ? 1.36 : outer ? 0.97 : 0.82, edge);
      disc(x, y, drive && heavy ? 0.88 : outer ? 0.61 : 0.5, drive ? '#edba73' : outer ? '#bfa578' : '#969d8e');
      if (drive && heavy) disc(x, y, 0.47, '#40362c');
      if (outer && !drive) {
        g.save();
        g.translate(x, y);
        g.rotate(t / r);
        g.globalAlpha = alpha * detail;
        g.fillStyle = '#443e34';
        g.fillRect(-0.35, -0.1, 0.7, 0.2);
        g.restore();
      }
    }
    if (tracks.snow || tracks.sand) {
      roundRect(g, x0 - radius, y0 - radius, run + 2 * radius, 2 * radius, radius, false);
      if (tracks.snow) {
        g.globalAlpha = alpha * tracks.snow;
        g.fillStyle = grad.snow;
        g.fill();
      }
      if (tracks.sand) {
        g.globalAlpha = alpha * tracks.sand;
        g.fillStyle = grad.sand;
        g.fill();
      }
    }
    g.restore();
  }

  function drawFieldTrim(g, d, h) {
    // The same lamp aperture, orange side panel and exhaust pipe remain
    // legible between the fittings. All mount coordinates follow the cab.
    g.save();
    g.lineCap = 'round';
    g.lineJoin = 'round';
    var ink = '#111e22';
    function box(x, y, w, l, r, c) {
      g.fillStyle = c;
      roundRect(g, x, y, w, l, r, true);
    }
    function line(c, w, a) {
      g.beginPath();
      g.moveTo(a[0], a[1]);
      for (var i = 2; i < a.length; i += 2) g.lineTo(a[i], a[i + 1]);
      g.strokeStyle = c;
      g.lineWidth = w;
      g.stroke();
    }
    function disc(x, y, r, c) {
      g.fillStyle = c;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
    // Rolled band at the foot of the stack.
    box(2.08, 7.35, 3.84, 1.53, 0.47, ink);
    box(2.49, 7.59, 3.04, 0.83, 0.26, d >= 2 ? '#b98955' : '#527171');
    box(2.63, 7.61, 1.73, 0.35, 0.13, d >= 2 ? '#f0cf90' : '#acc4b7');
    for (var i = 0; i < 2; i++) {
      var x = 6.18 - 0.29 * i,
        y = 12.41 + i * 1.29;
      box(x, y, 3.65, 0.77, 0.35, '#e5a459');
      box(x, y - 0.14, 3.65, 0.63, 0.31, '#73391f');
    }
    // Heel and its red glass. A single strip of steel follows the hull
    // contour on the little miner. No big wheel or cast box at tier one.

    if (h < 2) {
      g.beginPath();
      g.moveTo(2.69, 17.73);
      g.lineTo(7.04, 20.12);
      g.quadraticCurveTo(13.58, 20.77, 18.91, 17.73);
      g.strokeStyle = ink;
      g.lineWidth = 1.4;
      g.stroke();
      g.strokeStyle = '#527171';
      g.lineWidth = 0.7;
      g.stroke();
      line('#a1b9ae', 0.37, [2.68, 17.61, 7.15, 20]);
    }
    if (d >= 2) {
      // Shallow two-piece gearbox behind the stack. Spring clasp on the
      // lid echoes the band on the taller drum motor.
      box(-0.14, 10.42, 4.33, 7.99, 1.21, ink);
      box(0.45, 11.03, 3.2, 6.33, 0.68, '#345456');
      box(0.45, 11.03, 3.2, 2.96, 0.63, '#587f80');
      box(0.76, 11.21, 1.9, 0.43, 0.18, '#a3c0b4');
      box(0.46, 12.51, 3.12, 0.59, 0.13, '#d7af75');
      box(0.96, 14.23, 2.29, 0.63, 0.29, ink);
      box(0.96, 15.49, 2.29, 0.68, 0.29, ink);
      if (d === 3) {
        box(2.07, 3.66, 3.86, 3.9, 0.68, ink);
        for (var j = 0; j < 3; j++) box(2.32, 4.05 + j * 1.09, 3.28, 0.63, 0.2, '#8c9690');
      }
    }
    if (h >= 2) drawShortFender(g, h);
    disc(6, 16.5, 1.3, '#502e25');
    disc(6, 16.5, 0.96, '#af4226');
    if (d >= 2) {
      // Cast bearing and forward stay under the auger pivot.
      line(ink, 2.62, [11.37, 18.07, 13.18, 15.19, 17.38, 14.99]);
      line('#516769', 1.57, [11.37, 18.07, 13.18, 15.19, 17.38, 14.99]);
      line('#a7b5ab', 0.46, [11.16, 17.55, 12.99, 14.69, 16.69, 14.51]);
      disc(13.15, 15.14, 1.42, ink);
      disc(13.15, 15.14, 0.81, '#bb9257');
      disc(13.15, 15.14, 0.36, '#52402b');
    }
    g.restore();
  }

  function drawShortFender(g, h) {
    var ink = '#111e22',
      trim = '#456c6d';
    function line(c, w, a) {
      g.beginPath();
      g.moveTo(a[0], a[1]);
      for (var i = 2; i < a.length; i += 2) g.lineTo(a[i], a[i + 1]);
      g.strokeStyle = c;
      g.lineWidth = w;
      g.stroke();
    }

    // Short fender over the outboard gear, ending before the idler.
    var rail = [0.05, 17.29, 3.46, 17.29, 7.74, 19.85, 13.36, 19.52, 17.95, 17.44];
    line(ink, 2.15, rail);
    line('#36595b', 1.39, rail);
    line('#7fa4a0', 0.47, [0.18, 16.87, 3.53, 16.87, 7.88, 19.47, 12.2, 19.09]);
    line('#c1d3be', 0.35, [0.22, 16.85, 2.8, 16.85]);
    if (h >= 3) {
      line(ink, 2.21, [12.45, 19.5, 17.32, 17.87, 20.73, 18.26]);
      line(trim, 1.3, [12.45, 19.5, 17.32, 17.87, 20.73, 18.26]);
      line('#abc0b3', 0.4, [16.43, 17.76, 17.34, 17.46, 20.56, 17.84]);
    }
  }

  function drawCradle(g, h) {
    g.save();
    var ink = '#111e22';
    function path(p, c, w) {
      g.beginPath();
      g.moveTo(p[0], p[1]);
      for (var i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
      if (w) {
        g.strokeStyle = c;
        g.lineWidth = w;
        g.stroke();
      } else {
        g.closePath();
        g.fillStyle = c;
        g.fill();
      }
    }
    function box(x, y, w, h, r, c) {
      g.fillStyle = c;
      roundRect(g, x, y, w, h, r, true);
    }
    // Cast balance weight. Two broad planes, one worn cream band.
    if (h >= 4) {
      box(-2.0, 8.6, 6.35, 9.65, 1.7, ink);
      box(-1.2, 9.3, 5.2, 7.85, 1.05, '#4a7173');
      box(-0.3, 10.8, 4, 6.15, 0.58, '#274046');
      box(-1.14, 10.5, 4.9, 0.94, 0.25, '#e3c590');
      box(-0.55, 9.3, 2.93, 0.47, 0.2, '#a2c1b6');
      for (var i = 0; i < 3; i++) box(-0.13, 12.1 + i * 1.44, 2.91, 0.77, 0.33, '#121e24');
      path([2.4, 10.7, 4.5, 11.8, 3.2, 17.6, 1.65, 17.6], ink);
      // Continuous folded strip runs under the pod and into the ram.
      g.lineJoin = g.lineCap = 'round';
      var p = [
        -1.92, 16.7, 3.8, 16.7, 8.3, 18.85, 13.75, 18.85, 17.2, 15.6, 20.35, 16.25, 19.1, 18.55, 14.5, 20.8, 7.2,
        20.8, 2.9, 18.58, -1.92, 18.58, -1.92, 16.7
      ];
      path(p, ink, 1.0);
      path(p, '#315359');
      path([-1.6, 17, 3.6, 17, 8.15, 19.17, 13.85, 19.17, 17.3, 16.15], '#739b99', 0.67);
      path([-1.44, 17, 1.35, 17, 2.3, 17], '#afc4b6', 0.44);
      path([10.4, 19.7, 13.77, 19.7], '#273b3e', 0.51);
    } else {
      box(-0.16, 10.45, 4.42, 7.75, 0.92, ink);
      box(0.46, 11, 3.02, 6, 0.58, '#474c50');
      box(0.4, 11.13, 2.85, 0.63, 0.29, '#93938c');
      for (var i = 0; i < 3; i++) box(0.48, 12.42 + i * 1.32, 2.62, 0.59, 0.25, '#181e23');
      box(0.1, 16.56, 3.4, 1.2, 0.22, '#303b3c');
      path([0.54, 17.7, 3.64, 17.7, 8.75, 19.9, 14.4, 19.48, 18.5, 17.57], ink, 1.63);
      path([0.52, 17.42, 3.6, 17.42, 8.85, 19.66, 14.4, 19.24, 18.5, 17.3], '#808380', 0.65);
    }
    if (h === 2 || h === 3) drawShortFender(g, h);
    // Reinforce the side of the cradle, leaving the red running light
    // and bronze drive visible even with the sealed transmission.
    if (h >= 6) {
      path([-1.46, 16.48, -1.46, 10.97, -0.15, 9.42, 2.34, 9.42], ink, 1.45);
      path([-1.46, 16.48, -1.46, 10.97, -0.15, 9.42, 2.34, 9.42], '#92ada6', 0.72);
      path([0.7, 18.04, 3.62, 18.04, 8.1, 20.26, 13.85, 20.26, 17.05, 17.5], ink, 1.66);
      path([0.7, 18.04, 3.62, 18.04, 8.1, 20.26, 13.85, 20.26, 17.05, 17.5], '#b2976d', 0.68);
    }
    if (h >= 7) {
      box(5.71, 19.64, 9.45, 4.08, 1.78, ink);
      box(6.32, 20.1, 8.15, 2.99, 1.31, '#3c5e64');
      box(7.05, 20.34, 6.46, 0.49, 0.24, '#94b6ad');
      box(7.61, 21.43, 1.08, 0.91, 0.32, '#dcc090');
      box(12.1, 21.43, 1.08, 0.91, 0.32, '#dcc090');
    }
    // Collar, grille and recessed running lamp.
    box(2.12, 6.88, 3.77, 1.39, 0.43, ink);
    box(2.4, 7.05, 3.05, 0.75, 0.33, '#b68853');
    box(2.52, 7.04, 1.2, 0.33, 0.12, '#f2cd91');
    for (var i = 0; i < 2; i++) {
      box(6.3 - i * 0.27, 12.24 + i * 1.27, 3.52, 0.84, 0.39, '#e3a453');
      box(6.26 - i * 0.27, 12.12 + i * 1.27, 3.58, 0.65, 0.31, '#713820');
    }
    box(4.57, 15.16, 2.86, 2.42, 1.08, '#4e2d24');
    box(5.09, 15.48, 1.82, 1.8, 0.83, '#ad3f2c');
    // Triangular bracket above the forward roller.
    path(
      [12, 13, 13.22, 12.72, 16.68, 15.58, 15.33, 17.35, 12.22, 15.77, 11, 17.3, 10.6, 16.65, 10.8, 14.3],
      ink,
      0.82
    );
    path(
      [12, 13, 13.22, 12.72, 16.68, 15.58, 15.33, 17.35, 12.22, 15.77, 11, 17.3, 10.6, 16.65, 10.8, 14.3],
      '#49595b'
    );
    path([10.95, 16.2, 11.23, 14.51, 12.3, 13.35, 13.1, 13.24, 15.46, 15.11], '#a7b5ab', 0.59);
    box(11.45, 13.44, 2.36, 2.36, 1.1, ink);
    box(12, 13.8, 1.28, 1.3, 0.62, '#d2a864');
    g.restore();
  }

  // Brass and enamel plates follow the arc of the cupola. The visor stays clear.
  function drawRolledGuard(g, motion) {
    var f = motion.guardSlide == null ? 1 : motion.guardSlide;
    f = f * f * (3 - 2 * f);
    var ink = '#11191c',
      brass = '#dbb171';
    g.save();
    g.translate(12.6, 10.77);
    function slat(r, a, b, w, c) {
      g.beginPath();
      g.arc(0, 0, r, a, b);
      g.lineWidth = w;
      g.strokeStyle = c;
      g.stroke();
    }
    function stud(x, y, r, c) {
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fillStyle = c;
      g.fill();
    }
    var nose = -2.58 + f * 1.985,
      mid = -2.63 + f * 1.13;
    g.lineCap = 'butt';
    slat(6.72, -2.94, nose, 2.11, ink);
    slat(6.73, -2.92, nose, 1.15, '#a56f44');
    slat(7.05, -2.92, nose, 0.73, '#ebc88b');
    slat(7.24, -2.75, nose, 0.27, '#ffedbc');
    g.save();
    g.rotate(nose);
    g.translate(6.7, 0);
    var lip = Math.max(0, f - 0.42) / 0.58;
    g.rotate(-0.98 * lip);
    g.fillStyle = ink;
    roundRect(g, -1, -0.65, 2.05, 1.14 + 2.37 * lip, 0.42, true);
    g.fillStyle = brass;
    roundRect(g, -0.49, -0.57, 1, 0.7 + 2.21 * lip, 0.22, true);
    g.fillStyle = '#ffedbc';
    g.fillRect(0.1, -0.43, 0.35, 0.53 + 2.05 * lip);
    g.restore();
    slat(7.05, -2.94, mid, 2.58, ink);
    slat(7.06, -2.88, mid - 0.075, 1.68, '#416267');
    slat(7.6, -2.87, mid - 0.106, 0.5, '#97b6ae');
    slat(7.18, -3.12, -2.64, 2.93, ink);
    slat(7.22, -3.1, -2.7, 2.01, '#2c484c');
    slat(7.93, -3, -2.73, 0.45, '#678f90');
    stud(-7.13, -0.63, 1.41, ink);
    stud(-7.13, -0.63, 0.94, '#53797b');
    stud(-7.13, -0.68, 0.67, ink);
    stud(-7.13, -0.68, 0.42, '#d8ac70');
    g.restore();
  }
