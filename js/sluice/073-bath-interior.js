  // The main bath shares one view with the working boiler below. Water and
  // the copper rim use the same world geometry. Upper purchased floors
  // retain their original tower view when the player scrolls up.
  function bathInteriorBottom() {
    var F = BATH_FLOORS[0], curve = bathTubCurve(F, F.tubs[0]);
    return curve.y0 + curve.D + 28;
  }
  function bathMainRoomVisible() {
    var scene = hearthRoomLayout().scene;
    return cam.y + (scene.y + scene.h) / worldScale >= bathInteriorBottom() - 24;
  }
  function bathBoilerScreenRect() {
    return hearthRoomLayout().box;
  }
  function bathVesselPath(c, curve, outset, drop) {
    c.moveTo(curve.x0 - outset, curve.y0 - 16);
    for (var n = 0; n <= 96; n++) {
      var x = curve.x0 + (curve.x1 - curve.x0) * n / 96;
      c.lineTo(x + outset * (n / 48 - 1), curve.y0 + curve.depthAt(x) + drop);
    }
    c.lineTo(curve.x1 + outset, curve.y0 - 16); c.closePath();
  }
  function bathCopperWarmth(tempC) {
    // Stored copper energy sets this color, including its slow cooling after
    // the fuel burns out. Fire flicker and water temperature do not drive it.
    if (tempC === undefined) tempC = bathThermal ? bathThermal.copperC : 20;
    var warm = Math.max(0, Math.min(1, (tempC - 30) / 130));
    var glow = Math.max(0, Math.min(1, (tempC - 90) / 380));
    return { warm: warm * warm * (3 - 2 * warm), glow: glow * glow * (3 - 2 * glow) };
  }
  function bathCopperTint(c, curve, color, strength) {
    // The heated metal remains a continuous bowl. Keep some warmth up the
    // shoulders, with the strongest light across the underside over the fire.
    var tint = c.createLinearGradient(0, curve.y0, 0, curve.y0 + curve.D);
    tint.addColorStop(0, hearthArtColor(color, strength * 0.22));
    tint.addColorStop(0.48, hearthArtColor(color, strength * 0.62));
    tint.addColorStop(1, hearthArtColor(color, strength));
    return tint;
  }
  function bathDrawDryLiner(c, curve) {
    // This is the dry copper behind the liquid layer. A flat blue field made
    // a zero-litre tub look full before the hose had emitted any water.
    c.save(); c.beginPath(); bathVesselPath(c, curve, 0, 0); c.clip();
    var shade = c.createLinearGradient(0, curve.y0 - 16, 0, curve.y0 + curve.D);
    shade.addColorStop(0, BLD.woodDeep); shade.addColorStop(0.5, BLD.woodDark);
    shade.addColorStop(0.88, BLD.woodBase); shade.addColorStop(1, BLD.woodMid);
    c.fillStyle = shade; c.fillRect(curve.x0, curve.y0 - 16, curve.x1 - curve.x0, curve.D + 16);
    var heat = bathCopperWarmth();
    if (heat.warm > 0) {
      c.fillStyle = bathCopperTint(c, curve, BLD.redBright, heat.warm * 0.16);
      c.fillRect(curve.x0, curve.y0 - 16, curve.x1 - curve.x0, curve.D + 16);
    }
    if (heat.glow > 0) {
      c.fillStyle = bathCopperTint(c, curve, BLD.warmGlow, heat.glow * 0.24);
      c.fillRect(curve.x0, curve.y0 - 16, curve.x1 - curve.x0, curve.D + 16);
    }
    // Joined copper sheets and a few hammer marks read as a solid lining.
    // They stay fixed when the real water moves across them.
    for (var panel = 1; panel < 12; panel++) {
      var x = curve.x0 + (curve.x1 - curve.x0) * panel / 12;
      var bottom = curve.y0 + curve.depthAt(x);
      c.strokeStyle = hearthArtColor(BLD.woodDeep, 0.48); c.lineWidth = 2;
      c.beginPath(); c.moveTo(x, curve.y0 - 16); c.lineTo(x, bottom); c.stroke();
      c.strokeStyle = hearthArtColor(BLD.woodPale, 0.16); c.lineWidth = 0.8;
      c.beginPath(); c.moveTo(x + 2, curve.y0 - 16); c.lineTo(x + 2, bottom); c.stroke();
      for (var mark = 0; mark < 4; mark++) {
        var px = x - 18 - hearthArtHash(panel * 53 + mark * 11) * 38;
        var py = curve.y0 + (bottom - curve.y0) * (0.18 + mark * 0.2);
        c.fillStyle = hearthArtColor(BLD.woodDeep, 0.14); c.fillRect(px, py, 4, 1.5);
        c.fillStyle = hearthArtColor(BLD.woodPale, 0.10); c.fillRect(px, py + 1.5, 3, 0.8);
      }
    }
    c.restore();
  }
  function bathDrawVessel(c) {
    var F = BATH_FLOORS[0], curve = bathTubCurve(F, F.tubs[0]);
    var bottom = bathInteriorBottom(), left = cam.x - 2, width = screenW + 4;
    // The physical liner contains the water. Keep the sides visible so an
    // overflowing sheet can fall all the way to the floor before it is lost.
    c.fillStyle = BLD.woodDeep; c.fillRect(left, bottom - 11, width, screenH);
    bathInteriorTimber(c, curve.x0 - 161, bottom - 12, 189, 14);
    // Offset outward along the true bowl normal. The water-facing edge stays
    // exactly on depthAt(), including the steep shoulders near each lip.
    bathRimBand(c, curve, 0, 24, BLD.outline);
    bathRimBand(c, curve, 1, 21, BLD.woodDeep);
    bathRimBand(c, curve, 2, 17, BLD.woodDark);
    bathRimBand(c, curve, 3, 11, BLD.woodMid);
    bathRimBand(c, curve, 3, 5, BLD.woodPale);
    bathRimBand(c, curve, 12, 14, BLD.woodBase);
    bathRimBand(c, curve, 18, 19, BLD.goldDark);
    var heat = bathCopperWarmth();
    if (heat.warm > 0) bathRimBand(c, curve, 2, 18, bathCopperTint(c, curve, BLD.redBright, heat.warm * 0.42));
    if (heat.glow > 0) bathRimBand(c, curve, 3, 17, bathCopperTint(c, curve, BLD.warmGlow, heat.glow * 0.70));
    // Broad hammered copper plates, with seam straps and paired iron rivets.
    for (var n = 1; n < 12; n++) {
      if (n === 6) continue; // The small compass seal replaces the center strap.
      var x = curve.x0 + (curve.x1 - curve.x0) * n / 12;
      var p = bathRimPoint(curve, x, 0);
      c.save(); c.translate(p.x, p.y); c.rotate(Math.atan2(-p.nx, p.ny));
      c.fillStyle = BLD.woodDeep; c.fillRect(-2, 6, 4, 15);
      c.fillStyle = BLD.woodLight; c.fillRect(-1, 6, 1, 14);
      hearthIronBolt(c, -6, 15, 1.8); hearthIronBolt(c, 6, 15, 1.8);
      c.restore();
    }
    bathDrawCopperGeometry(c, curve);
    for (var side = 0; side < 2; side++) {
      var x = side ? curve.x1 + 11 : curve.x0 - 11;
      c.fillStyle = BLD.outline; hearthChamfer(c, x - 20, curve.y0 - 20, 40, 11, 3); c.fill();
      c.fillStyle = BLD.woodDark; c.fillRect(x - 18, curve.y0 - 18, 36, 7);
      c.fillStyle = BLD.woodPale; c.fillRect(x - 17, curve.y0 - 18, 34, 1);
      hearthIronBolt(c, x - 12, curve.y0 - 14, 1.5); hearthIronBolt(c, x + 12, curve.y0 - 14, 1.5);
    }
  }
  // Quiet compass-work in the copper itself: a seven-circle center seal and
  // two overlapping-circle marks at the golden sections of the opening.
  function bathDrawCopperGeometry(c, curve) {
    var phi = (1 + Math.sqrt(5)) / 2, section = 1 / (phi * phi);
    var positions = [section, 0.5, 1 - section];
    for (var i = 0; i < positions.length; i++) {
      var p = bathRimPoint(curve, curve.x0 + (curve.x1 - curve.x0) * positions[i], 13);
      c.save(); c.translate(p.x, p.y); c.rotate(Math.atan2(-p.nx, p.ny));
      if (i === 1) {
        // Set flush into the existing rim, with a worn copper face and small
        // attachment rivets. The ornament never changes the water boundary.
        c.fillStyle = BLD.outline; c.beginPath(); c.arc(0, 0, 10.8, 0, Math.PI * 2); c.fill();
        c.fillStyle = BLD.woodDark; c.beginPath(); c.arc(0, 0, 9.8, 0, Math.PI * 2); c.fill();
        c.fillStyle = BLD.woodBase; c.beginPath(); c.arc(0, -0.35, 9.2, 0, Math.PI * 2); c.fill();
        c.strokeStyle = hearthArtColor(BLD.woodPale, 0.55); c.lineWidth = 0.6;
        c.beginPath(); c.arc(0, -0.35, 8.6, 0, Math.PI * 2); c.stroke();
        hearthIronBolt(c, -15, 1, 1.5); hearthIronBolt(c, 15, 1, 1.5);
      }
      // A shallow dark cut with one light edge reads as engraving, not glow.
      for (var pass = 0; pass < 2; pass++) {
        var r = i === 1 ? 3.7 : 3.5, offset = pass ? -0.35 : 0.35;
        c.strokeStyle = hearthArtColor(pass ? BLD.woodPale : BLD.woodDeep, pass ? 0.5 : 0.65);
        c.lineWidth = pass ? 0.55 : 0.8; c.beginPath();
        if (i === 1) {
          c.moveTo(r, offset); c.arc(0, offset, r, 0, Math.PI * 2);
          for (var petal = 0; petal < 6; petal++) {
            var angle = petal * Math.PI / 3 - Math.PI / 2;
            var cx = Math.cos(angle) * r, cy = Math.sin(angle) * r + offset;
            c.moveTo(cx + r, cy); c.arc(cx, cy, r, 0, Math.PI * 2);
          }
        } else {
          c.moveTo(r / 2, offset); c.arc(-r / 2, offset, r, 0, Math.PI * 2);
          c.moveTo(r * 1.5, offset); c.arc(r / 2, offset, r, 0, Math.PI * 2);
        }
        c.stroke();
      }
      c.restore();
    }
  }
  function bathRimPoint(curve, x, offset) {
    var a = Math.max(curve.x0, x - 0.5), b = Math.min(curve.x1, x + 0.5);
    var slope = (curve.depthAt(b) - curve.depthAt(a)) / Math.max(0.001, b - a);
    var ny = 1 / Math.sqrt(1 + slope * slope), nx = -slope * ny;
    return { x: x + nx * offset, y: curve.y0 + curve.depthAt(x) + ny * offset, nx: nx, ny: ny };
  }
  function bathRimBand(c, curve, inner, outer, color) {
    c.fillStyle = color; c.beginPath();
    c.moveTo(curve.x0 - inner, curve.y0 - 16);
    for (var n = 0; n <= 96; n++) {
      var p = bathRimPoint(curve, curve.x0 + (curve.x1 - curve.x0) * n / 96, inner);
      c.lineTo(p.x, p.y);
    }
    c.lineTo(curve.x1 + inner, curve.y0 - 16);
    c.lineTo(curve.x1 + outer, curve.y0 - 16);
    for (var n = 96; n >= 0; n--) {
      var p = bathRimPoint(curve, curve.x0 + (curve.x1 - curve.x0) * n / 96, outer);
      c.lineTo(p.x, p.y);
    }
    c.lineTo(curve.x0 - outer, curve.y0 - 16);
    c.closePath(); c.fill();
  }
  var bathInteriorHalo = null;
  function bathInteriorLight(c, x, y, radius) {
    if (!bathInteriorHalo) {
      bathInteriorHalo = document.createElement('canvas');
      bathInteriorHalo.width = bathInteriorHalo.height = 128;
      var g = bathInteriorHalo.getContext('2d');
      var glow = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      glow.addColorStop(0, hearthArtColor(BLD.warmGlow, 0.28));
      glow.addColorStop(0.24, hearthArtColor(BLD.warmGlow, 0.16));
      glow.addColorStop(0.62, hearthArtColor(BLD.warmGlow, 0.045));
      glow.addColorStop(1, hearthArtColor(BLD.warmGlow, 0));
      g.fillStyle = glow; g.fillRect(0, 0, 128, 128);
    }
    c.drawImage(bathInteriorHalo, x - radius, y - radius, radius * 2, radius * 2);
  }
  function bathInteriorTimber(c, x, y, w, h) {
    c.fillStyle = BLD.woodDeep; c.fillRect(x, y, w, h);
    c.fillStyle = BLD.woodDark; c.fillRect(x + 2, y + 2, w - 5, h - 5);
    c.fillStyle = hearthArtColor(BLD.woodBase, 0.65);
    c.fillRect(x + 2, y + 2, w - 5, 2); c.fillRect(x + 2, y + 4, 2, h - 8);
    c.fillStyle = hearthArtColor(BLD.woodDeep, 0.5);
    c.fillRect(x + w - 5, y + 4, 3, h - 7); c.fillRect(x + 4, y + h - 5, w - 8, 3);
  }
  function bathInteriorLantern(c, x, y, scale) {
    bathInteriorLight(c, x, y + 9 * scale, 148 * scale);
    c.save(); c.translate(x, y); c.scale(scale, scale);
    // A short wall bracket fixes the lamp to the lintel rather than the sky.
    c.fillStyle = BLD.metalDark; c.fillRect(-5, -19, 10, 17);
    c.fillStyle = BLD.metalLight; c.fillRect(-4, -18, 1, 14);
    hearthIronBolt(c, 0, -14, 1.8);
    c.fillStyle = BLD.outline;
    c.beginPath(); c.moveTo(-9, -4); c.lineTo(9, -4); c.lineTo(15, 4);
    c.lineTo(15, 21); c.lineTo(9, 29); c.lineTo(-9, 29);
    c.lineTo(-15, 21); c.lineTo(-15, 4); c.closePath(); c.fill();
    c.fillStyle = BLD.goldDark;
    c.beginPath(); c.ellipse(0, 12, 12, 16, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = BLD.goldBright;
    c.beginPath(); c.ellipse(-1.5, 11, 9, 14, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = BLD.warmGlow;
    c.beginPath(); c.ellipse(-3, 9, 5, 11, 0, 0, Math.PI * 2); c.fill();
    c.strokeStyle = hearthArtColor(BLD.goldDark, 0.65); c.lineWidth = 1.3;
    for (var side = -1; side <= 1; side += 2) {
      c.beginPath(); c.moveTo(side * 5, -1);
      c.quadraticCurveTo(side * 11, 12, side * 5, 26); c.stroke();
    }
    c.fillStyle = BLD.metalDark; c.fillRect(-12, -5, 24, 5); c.fillRect(-10, 26, 20, 5);
    c.fillStyle = BLD.metalLight; c.fillRect(-11, -5, 20, 1);
    c.fillStyle = BLD.goldDark; c.fillRect(-5, 31, 10, 3);
    c.restore();
  }
  function bathInteriorNameboard(c, x, y, scale) {
    c.save(); c.translate(x, y); c.scale(scale, scale);
    // The stepped carved crown repeats the window casings on the exterior.
    c.fillStyle = BLD.woodDeep;
    c.beginPath(); c.moveTo(-125, 57); c.lineTo(-125, -3); c.lineTo(-113, -3);
    c.lineTo(-113, -11); c.lineTo(-30, -11); c.lineTo(0, -19);
    c.lineTo(30, -11); c.lineTo(113, -11); c.lineTo(113, -3);
    c.lineTo(125, -3); c.lineTo(125, 57); c.closePath(); c.fill();
    bathInteriorTimber(c, -120, -5, 240, 58);
    c.fillStyle = BLD.woodBase; c.fillRect(-113, -9, 226, 3);
    c.fillStyle = BLD.woodMid; c.fillRect(-112, -9, 222, 1);
    c.fillStyle = BLD.woodDeep; c.fillRect(-106, 3, 212, 42);
    c.strokeStyle = hearthArtColor(BLD.goldDark, 0.7); c.lineWidth = 1;
    c.strokeRect(-103, 6, 206, 36);
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillStyle = BLD.goldPale; c.font = '23px ' + UI_FONT; c.fillText('Б А Н Я', 0, 20);
    c.fillStyle = BLD.woodPale; c.font = '8px ' + UI_FONT; c.fillText('THE BATHHOUSE', 0, 35);
    for (var side = -1; side <= 1; side += 2) {
      c.fillStyle = BLD.woodBase; c.fillRect(side * 114 - 2, 8, 4, 30);
      c.fillStyle = BLD.woodDeep; c.fillRect(side * 114 - 1, 16, 2, 14);
    }
    c.fillStyle = BLD.woodMid;
    c.beginPath(); c.moveTo(0, -15); c.lineTo(5, -11); c.lineTo(0, -7); c.lineTo(-5, -11); c.closePath(); c.fill();
    c.restore();
  }
  // A narrow view across the valley from the high windows. The weather
  // uses the same accumulated drift as the air above the village.
  function bathValleyGlazing(c, x, y, w, h, side) {
    if (w < 50 || h < 30) return;
    c.save();
    c.translate(x, y);
    bathInteriorTimber(c, -11, -10, w + 22, h + 24);
    c.fillStyle = '#201e24'; c.fillRect(-4, -5, w + 8, h + 9);
    c.save(); c.beginPath(); c.rect(0, 0, w, h); c.clip();
    var altitude = Math.sin((timeOfDay - 0.25) * Math.PI * 2);
    var day = Math.max(0, Math.min(1, altitude * 2.4 + 0.39));
    var amber = Math.max(0, 1 - Math.abs(altitude) * 3.2);
    function tone(a, b, sunset) {
      var v = mtnMix(mtnRGB(a), mtnRGB(b), day);
      return mtnCSS(sunset ? mtnMix(v, mtnRGB(sunset), amber) : v);
    }
    var sky = c.createLinearGradient(0, 0, 0, h * 0.8);
    sky.addColorStop(0, tone('#0a142c', '#679ac6', '#676392'));
    sky.addColorStop(1, tone('#385683', '#e6edf1', '#ffba76'));
    c.fillStyle = sky; c.fillRect(0, 0, w, h);
    if (day < 0.8) {
      c.fillStyle = '#ffecc5'; c.globalAlpha = 0.8 - day;
      for (var i = 0; i < 25; i++) c.fillRect(hearthArtHash(i + x) * w, hearthArtHash(18 * i) * h * 0.6, 1.7, 1.7);
      c.globalAlpha = 1;
    }
    var ridge = tone('#202e50', '#7093a6', '#925971');
    var shade = tone('#181f3c', '#456b84', '#553e64');
    var cap = tone('#7086b0', '#f6fbff', '#ffdebe');
    // The two windows see different sections of the same glacial range.
    for (var j = 0; j < 6; j++) {
      var px = w * (j - 0.2) / 5;
      var summit = h * ((j === (side ? 1 : 3)) ? 0.13 : 0.29 + 0.34 * hearthArtHash(j * 23 + side));
      c.save(); c.translate(px, summit); c.scale(h / 100, h / 100);
      c.fillStyle = ridge; c.beginPath(); c.moveTo(-142, 94);
      c.lineTo(-42, 32); c.lineTo(-31, 30); c.lineTo(-5, 4); c.lineTo(0, 0);
      c.lineTo(26, 27); c.lineTo(39, 24); c.lineTo(117, 92); c.closePath(); c.fill();
      c.fillStyle = shade; c.beginPath(); c.moveTo(0, 0); c.lineTo(26, 27);
      c.lineTo(39, 24); c.lineTo(117, 92); c.lineTo(15, 92); c.lineTo(6, 28); c.fill();
      c.fillStyle = cap; c.beginPath(); c.moveTo(-34, 31); c.lineTo(0, 0); c.lineTo(23, 25);
      c.lineTo(8, 15); c.lineTo(7, 23); c.lineTo(0, 10); c.lineTo(-13, 26);
      c.lineTo(-11, 16); c.closePath(); c.fill(); c.restore();
    }
    var pine = tone('#121833', '#23464e');
    for (var layer = 0; layer < 2; layer++) {
      c.fillStyle = layer ? pine : tone('#202842', '#507378');
      c.beginPath(); c.rect(0, h * 0.87, w, h * 0.13);
      for (var q = 0; q < w + 20; q += layer ? 17 : 8) {
        var r = hearthArtHash(q * 32 + x);
        var tree = h * (layer ? 0.12 + 0.51 * r * r : 0.24 + 0.17 * r);
        var sway = (surfaceWind.current || 0) * tree * 0.085;
        c.moveTo(q + sway, h - tree);
        for (var s = 1; s <= 3; s++) {
          c.lineTo(q + s * tree * 0.066, h - tree + tree * s / 3);
          c.lineTo(q + s * tree * 0.034, h - tree + tree * s / 3);
        }
        for (var a = 3; a >= 1; a--) {
          c.lineTo(q - a * tree * 0.027, h - tree + tree * a / 3);
          c.lineTo(q - a * tree * 0.071, h - tree + tree * a / 3);
        }
        c.closePath();
      }
      c.fill();
    }
    var wet = weather.pcp || 0, snowing = rain.climate && rain.climate.kind === 'snow';
    var age = surfaceWind.age || 0, drift = surfaceWind.distance || 0;
    c.fillStyle = snowing ? '#f0fbff' : '#bfe4ff8c';
    for (var n = 0; n < wet * w * 0.57; n++) {
      var speed = 0.4 + hearthArtHash(n + x) * 0.6;
      var dx = n * 197.3 + drift * speed + Math.sin(age * 2 + n) * 8;
      var dy = n * 43.1 + age * speed * (snowing ? 59 : 308);
      c.fillRect((dx % w + w) % w, dy % h, speed * 2.6, snowing ? speed * 2.5 : 7);
    }
    var mist = c.createLinearGradient(0, 0, 0, h);
    mist.addColorStop(0, '#10182f4d'); mist.addColorStop(0.38, '#13152113');
    mist.addColorStop(0.88, '#ffe3c51c'); mist.addColorStop(1, '#f1ffff66');
    c.fillStyle = mist; c.fillRect(0, 0, w, h);
    if (typeof bathWindowDew === 'function') bathWindowDew(c, w, h, side);
    var count = Math.max(2, Math.round(w / 74));
    for (var b = 1; b < count; b++) {
      var bar = b * w / count;
      c.fillStyle = '#35222a'; c.fillRect(bar - 3, 0, 6, h);
      c.fillStyle = '#a85d43'; c.fillRect(bar - 2, 0, 1.5, h);
    }
    c.fillStyle = '#38232b'; c.fillRect(0, h * 0.33, w, 5);
    c.fillStyle = '#ab6448'; c.fillRect(0, h * 0.33, w, 1);
    c.restore();
    bathInteriorTimber(c, -17, h + 4, w + 34, 12);
    c.fillStyle = '#df975c'; c.fillRect(-13, h + 5, w + 26, 1.5);
    c.restore();
  }

  // The pipework and dial sit behind the spill path. The needle follows
  // the actual stored heat in the copper rather than a looping animation.
  function bathSupplyWall(c, curve, floor) {
    c.save(); c.translate(curve.x0, floor);
    c.beginPath(); c.rect(-161, 14, 161, 214); c.clip();
    c.fillStyle = '#2b1a21'; c.fillRect(-161, 14, 161, 214);
    for (var i = 0; i < 10; i++) {
      for (var j = 0; j < 5; j++) {
        var x = -196 + j * 50 + (i % 2) * 25;
        c.fillStyle = (i + j) % 3 ? '#43282a' : '#4f302c';
        c.fillRect(x, 18 + i * 21, 48, 19);
      }
    }
    bathInteriorTimber(c, -161, 12, 20, 215);
    bathInteriorTimber(c, -25, 12, 24, 215);
    c.lineJoin = 'round';
    c.beginPath(); c.moveTo(-116, 14); c.lineTo(-116, 56); c.lineTo(-62, 56); c.lineTo(-62, 182); c.lineTo(-8, 182); c.lineTo(-8, 240);
    c.strokeStyle = '#1b151e'; c.lineWidth = 15; c.stroke();
    c.strokeStyle = '#9d5d36'; c.lineWidth = 10; c.stroke();
    c.strokeStyle = '#d69b5d'; c.lineWidth = 2; c.stroke();
    for (var k = 0; k < 2; k++) {
      c.fillStyle = '#24222c'; c.fillRect(-71, 78 + k * 77, 18, 8);
      c.fillStyle = '#7c807a'; c.fillRect(-70, 79 + k * 77, 16, 2);
    }
    c.fillStyle = '#241923'; c.fillRect(-130, 31, 28, 11);
    c.fillStyle = '#656570'; c.fillRect(-128, 33, 24, 3);
    hearthIronBolt(c, -116, 38, 2);
    c.translate(-62, 121);
    for (var r = 0; r < 4; r++) {
      c.beginPath(); c.arc(0, 0, 26 - r * 2.5, 0, Math.PI * 2);
      c.fillStyle = ['#241621','#b47743','#4d3024','#d8b98a'][r]; c.fill();
    }
    for (var m = -5; m <= 5; m++) {
      c.save(); c.rotate(m * 0.42);
      c.fillStyle = m > 2 ? '#a94a30' : '#5b382b'; c.fillRect(-1, -17, 2, 4);
      c.restore();
    }
    c.rotate(-2.1 + 4.2 * Math.min(1, Math.max(0, ((bathThermal ? bathThermal.copperC : 20) - 20) / 68)));
    c.fillStyle = '#a33a28'; c.fillRect(-1.4, -14, 2.8, 19); hearthIronBolt(c, 0, 0, 3);
    c.restore();
  }

  function bathDrawInteriorWall(view) {
    var F = BATH_FLOORS[0], curve = bathTubCurve(F, F.tubs[0]);
    var c = ctx, x = view ? view.x : cam.x, top = view ? view.y : cam.y;
    var width = view ? view.w : screenW, height = view ? view.h : screenH, floor = F.fr * TILE;
    var bounds = bathToolBounds(), left = bounds.left + 18, right = bounds.right + 24;
    var mid = (curve.x0 + curve.x1) / 2, beamY = bounds.top - 26;
    c.save();
    c.fillStyle = BLD.woodDeep; c.fillRect(x, top, width, height);
    // Broad shiplap courses sit in quiet shadow behind the raised joinery.
    c.fillStyle = hearthArtColor(BLD.woodDark, 0.6); c.fillRect(x, top, width, floor - top);
    for (var row = Math.floor(top / 42); row * 42 < floor; row++) {
      var by = row * 42, tint = hearthArtHash(row * 43);
      c.fillStyle = hearthArtColor(BLD.woodBase, 0.06 + tint * 0.05);
      c.fillRect(x, by + 2, width, 38);
      c.fillStyle = hearthArtColor(BLD.woodDeep, 0.45); c.fillRect(x, by + 40, width, 2);
      c.fillStyle = hearthArtColor(BLD.woodMid, 0.10); c.fillRect(x, by + 2, width, 1);
      // Sparse grain follows the boards, never a full-height stripe pattern.
      for (var bx = Math.floor(x / 180) * 180; bx < x + width; bx += 180) {
        var seed = row * 91 + bx, gx = bx + 24 + hearthArtHash(seed) * 100;
        var gy = by + 12 + hearthArtHash(seed + 7) * 18;
        c.fillStyle = hearthArtColor(BLD.woodDeep, 0.18); c.fillRect(gx, gy, 20, 1);
        c.fillRect(gx + 13, gy + 3, 9, 1);
      }
    }
    // A shallow timber roof and pegged posts make the large upper wall a room.
    var rise = Math.max(0, Math.min(100, beamY - top - 24 / worldScale));
    c.fillStyle = hearthArtColor(BLD.woodDeep, 0.6);
    c.beginPath(); c.moveTo(x, top); c.lineTo(x + width, top);
    c.lineTo(x + width, beamY); c.lineTo(right, beamY);
    c.lineTo(mid, beamY - rise); c.lineTo(left, beamY); c.lineTo(x, beamY); c.closePath(); c.fill();
    if (rise > 30) bathInteriorTimber(c, mid - 8, beamY - rise, 16, rise + 8);
    c.strokeStyle = BLD.woodDeep; c.lineWidth = 24; c.lineJoin = 'round';
    c.beginPath(); c.moveTo(left, beamY); c.lineTo(mid, beamY - rise); c.lineTo(right, beamY); c.stroke();
    c.strokeStyle = BLD.woodDark; c.lineWidth = 16; c.stroke();
    c.strokeStyle = hearthArtColor(BLD.woodBase, 0.65); c.lineWidth = 2;
    c.beginPath(); c.moveTo(left, beamY - 6); c.lineTo(mid, beamY - rise - 6); c.lineTo(right, beamY - 6); c.stroke();
    bathInteriorTimber(c, left - 12, beamY, 24, floor - beamY + 18);
    bathInteriorTimber(c, right - 12, beamY, 24, floor - beamY + 18);
    bathInteriorTimber(c, left - 22, beamY - 7, right - left + 44, 28);
    for (var side = 0; side < 2; side++) {
      var px = side ? right : left, dir = side ? -1 : 1;
      c.strokeStyle = BLD.woodDeep; c.lineWidth = 17;
      c.beginPath(); c.moveTo(px, beamY + 74); c.quadraticCurveTo(px + dir * 26, beamY + 34, px + dir * 68, beamY + 18); c.stroke();
      c.strokeStyle = BLD.woodDark; c.lineWidth = 11; c.stroke();
      hearthIronBolt(c, px, beamY + 8, 2.5);
    }
    bathToolDrawRail(c, bounds);
    var detailScale = Math.max(0.65, 0.6 / worldScale), signY = curve.y0 - 104;
    var lintelY = signY + 17 * detailScale;
    var glassTop = bounds.top + 15, glassHeight = floor - 35 - glassTop;
    bathValleyGlazing(c, mid - 632, glassTop, 425, glassHeight, 0);
    bathValleyGlazing(c, mid + 207, glassTop, 218, glassHeight, 1);
    bathInteriorTimber(c, mid - 191, lintelY, 382, 15 * detailScale);
    for (var peg = -1; peg <= 1; peg += 2) {
      bathInteriorTimber(c, mid + peg * 167 - 6, bounds.top + 1, 12, lintelY - bounds.top);
    }
    // The lanterns and nameboard all mount to the same carved lintel.
    for (var k = 0; k < 2; k++) {
      var lx = mid + (k ? 167 : -167);
      bathInteriorLantern(c, lx, lintelY + 6 * detailScale, detailScale * 1.35);
    }
    if (view || worldScale >= 0.65) bathInteriorNameboard(c, mid, signY, detailScale);
    if (typeof bathWallDetails === 'function') bathWallDetails(c, curve, left, floor, glassTop, glassHeight);
    // The rubber seal ends at the actual origin of the jet.
    var tap = bathTapPoint(), tapX = tap.x, tapY = tap.y;
    c.lineCap = 'round'; c.lineJoin = 'round'; c.strokeStyle = BLD.outline; c.lineWidth = 12;
    c.beginPath(); c.moveTo(left + 16, beamY + 26); c.lineTo(left + 16, tapY - 28);
    c.lineTo(tapX - 20, tapY - 28); c.quadraticCurveTo(tapX, tapY - 28, tapX, tapY - 8);
    c.lineTo(tapX, tapY); c.stroke();
    c.strokeStyle = BLD.goldDark; c.lineWidth = 8; c.stroke();
    c.strokeStyle = hearthArtColor(BLD.goldBright, 0.65); c.lineWidth = 1.5; c.stroke();
    for (var clamp = 0; clamp < 2; clamp++) {
      var cy = tapY - 50 - clamp * 72;
      if (cy < beamY + 30) continue;
      c.fillStyle = BLD.metalDark; c.fillRect(left + 8, cy, 16, 6);
      hearthIronBolt(c, left + 11, cy + 2, 1.4);
    }
    c.save(); c.translate(tapX, tapY);
    c.fillStyle = BLD.outline; c.fillRect(-12, -20, 24, 21);
    c.fillStyle = BLD.goldDark; c.fillRect(-9, -20, 18, 16);
    c.fillStyle = BLD.goldBright; c.fillRect(-5, -20, 4, 16);
    c.fillStyle = BLD.metalDark; c.fillRect(-11, -6, 22, 6);
    c.fillStyle = BLD.metalLight; c.fillRect(-10, -6, 20, 2);
    c.translate(0, -23);
    c.scale(Math.max(1, 0.78 / worldScale), Math.max(1, 0.78 / worldScale));
    c.rotate(bathTap.flow * 2.4);
    c.beginPath(); c.arc(0, 0, 17, 0, Math.PI * 2); c.fillStyle = '#20272b'; c.fill();
    for (var spoke = 0; spoke < 3; spoke++) {
      c.rotate(2 * Math.PI / 3); c.fillStyle = '#9fc8c3'; c.fillRect(-2, 0, 4, 15);
    }
    c.lineWidth = 5; c.strokeStyle = BLD.outline; c.stroke();
    c.lineWidth = 3; c.strokeStyle = bathTap.left ? '#92edd8' : BLD.goldPale; c.stroke();
    hearthIronBolt(c, 0, 0, 5); c.restore();
    // The waiting landing remains level with the actual guest contacts.
    var landingLeft = (F.c0 - 1) * TILE, landingRight = curve.x0 - 8;
    bathInteriorTimber(c, landingLeft, floor, landingRight - landingLeft, 18);
    c.fillStyle = BLD.woodMid; c.fillRect(landingLeft, floor, landingRight - landingLeft, 2);
    // Allow the instrument to clear the control rack even on a short screen.
    var panel = hearthRoomLayout().controls;
    var clearance = curve.x0 - cam.x - (panel.x + panel.w + 13) / worldScale;
    if (clearance > 45) {
      var gaugeScale = Math.min(1, clearance / 150);
      c.save(); c.translate(curve.x0, floor); c.scale(gaugeScale, gaugeScale);
      c.translate(-curve.x0, -floor); bathSupplyWall(c, curve, floor); c.restore();
    }
    c.fillStyle = BLD.woodDeep; c.fillRect(curve.x0, curve.y0 - 16, curve.x1 - curve.x0, curve.D + 24);
    bathDrawDryLiner(c, curve);
    c.restore();
  }
  function bathDrawInterior() {
    var ws = dpr * worldScale;
    ctx.setTransform(ws, 0, 0, ws, -Math.round(cam.x * ws), -Math.round(cam.y * ws));
    bathDrawInteriorWall();
    var foreground = uiTopEnsure();
    if (foreground) {
      foreground.setTransform(1, 0, 0, 1, 0, 0);
      foreground.clearRect(0, 0, uiTopCanvas.width, uiTopCanvas.height);
      foreground.setTransform(ws, 0, 0, ws, -Math.round(cam.x * ws), -Math.round(cam.y * ws));
      bathDrawVessel(foreground);
    }
    drawLiquids(); bathWorldSmokeVisibility(true);
    var previous = ctx;
    try {
      if (foreground) ctx = foreground;
      ctx.setTransform(ws, 0, 0, ws, -Math.round(cam.x * ws), -Math.round(cam.y * ws));
      bathArrivalDraw(ctx);
      if (typeof bathAtmosphere === 'function') bathAtmosphere(ctx);
      if (typeof bathLoftDraw === 'function') bathLoftDraw(ctx);
      if (typeof bathPlayDraw === 'function') bathPlayDraw(ctx);
      if (typeof bathBellDraw === 'function') bathBellDraw(ctx);
      bathDrawGuests();
      if (typeof bathPersonDraw === 'function') bathPersonDraw(ctx);
      if (typeof bathThermalDraw === 'function') bathThermalDraw(ctx);
      bathToolDraw(ctx);
      if (typeof bathDrawHand === 'function') bathDrawHand(ctx);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      hearthButtons = [];
      hearthDrawStation(ctx);
      bathDrawServiceHUD();
      hearthDrawOverlays(ctx);
    } finally { ctx = previous; }
    return true;
  }
  function bathInteriorWarm(c) {
    var previous = ctx, buttons = hearthButtons, copperC = bathThermal ? bathThermal.copperC : 20;
    c.save();
    try {
      ctx = c;
      var curve = bathTubCurve(BATH_FLOORS[0], BATH_FLOORS[0].tubs[0]);
      c.save(); c.scale(0.7, 0.7); c.translate(-curve.x0 + 140, -curve.y0 + 270);
      bathDrawInteriorWall({ x: curve.x0 - 140, y: curve.y0 - 270, w: curve.x1 - curve.x0 + 280, h: 520 });
      c.restore();
      c.translate(-curve.x0, -curve.y0);
      bathDrawDryLiner(c, curve);
      bathDrawVessel(c);
      if (bathThermal) bathThermal.copperC = 400;
      bathDrawDryLiner(c, curve);
      bathDrawVessel(c);
      if (bathThermal) bathThermal.copperC = copperC;
      bathArrivalWarm(c, curve);
      if (typeof bathThermalWarm === 'function') bathThermalWarm(c);
      var b = bathToolBounds(), x = (curve.x0 + curve.x1) / 2, y = curve.y0 - 50;
      ['claw', 'hose'].forEach(function (mode) {
        bathToolDraw(c, { mode: mode, x: x, y: y, railX: x, tilt: 0.2, jaw: 0.5, flow: 1,
          rope: [{ x: x, y: b.top }, { x: x + 12, y: y - 40 }, { x: x, y: y }] });
      });
      c.setTransform(1, 0, 0, 1, 0, 0);
      hearthDrawCasing(c, { x: 24, y: 30, w: 208, h: 160 }, hearthBeds.boiler, false);
      hearthDrawStriker(c, 240, 60, 1, 0.5);
      drawBathSilos(c, 0, 0, 250, 110, { labels: true });
      // Compact phone actions and the shared navigation readout.
      hearthButtons = [];
      hearthButton(c, { x: 0, y: 150, w: 140, h: 52 }, 'WATER / 200 L', 'warm', true);
      hearthButton(c, { x: 148, y: 150, w: 100, h: 52 }, 'GUEST 1 SOAKING', 'warm', false);
      hearthButton(c, { x: 0, y: 212, w: 72, h: 44 }, 'WATER / 106 L', 'warm', true);
      hearthText(c, '450 L / 40.0 C', 12, 270, 12, BLD.cream);
      hearthText(c, GAME_VERSION + ' / 50 FPS', 12, 282, 8, UIT_DIM);
    } finally { hearthButtons = buttons; if (bathThermal) bathThermal.copperC = copperC; c.restore(); ctx = previous; }
  }
