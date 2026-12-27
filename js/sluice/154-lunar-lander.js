  // Hollow Creek's survey boat. Paint the rigid parts once, at two samples
  // per world pixel so the fine struts hold together even on the wide view.
  var lunarLanderHull;
  function lunarBuildLander() {
    var plate = document.createElement('canvas');
    plate.width = 168; plate.height = 158;
    var g = plate.getContext('2d'), b = BLD, ink = b.outline, ivory = '#fff4d4';
    g.setTransform(2, 0, 0, 2, 84, 0);
    function box(color, x, y, w, h) {
      g.fillStyle = color;
      g.fillRect(x, y, w, h);
    }
    function face(color, pts) {
      g.beginPath();
      g.moveTo(pts[0], pts[1]);
      for (var i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
      g.fillStyle = color;
      g.fill();
    }
    function rod(color, width, x, y, u, v) {
      g.lineWidth = width;
      g.strokeStyle = color;
      g.beginPath(); g.moveTo(x, y); g.lineTo(u, v); g.stroke();
    }
    function pivot(x, y) {
      box(ink, x - 2, y - 1.5, 4, 3);
      box(b.metalBase, x - 1.5, y - 1, 3, 2);
      box(ivory, x - 1, y - 1, 1, 1);
    }
    function shoe(x, rear) {
      var y = 78;
      face(ink, [x-5,y, x-6,y-2, x-2,y-4, x+2,y-4, x+6,y-2, x+5,y]);
      face(rear ? b.goldDark : b.goldBright, [x-5,y-2, x-2,y-3, x+2,y-3, x+5,y-2, x+4,y-1, x-4,y-1]);
      box(rear ? b.metalBase : b.goldPale, x-4, y-2.5, 3, 1);
      box(b.woodDark, x+2, y-2, 3, 1);
    }

    // Two dark legs behind the bell, two sprung outriggers in front.
    for (var d = -1; d <= 1; d += 2) {
      rod(ink, 3, d*9, 56, d*21, 75);
      rod(b.metalLight, 1, d*9-.5, 56, d*21-.5, 75);
      rod(b.metalDark, 2, d*18, 54, d*17, 69);
      shoe(d*21, true);
      rod(ink, 2.5, d*10, 56, d*32, 69);
      rod(b.metalPale, 1, d*10, 55.5, d*32, 68.5);
      rod(ink, 2, d*19, 56, d*29, 58);
      rod(b.goldPale, .8, d*19, 55.5, d*29, 57.5);
      rod(ink, 3, d*21, 43, d*35, 76);
      rod(b.metalPale, 1.5, d*21-.25, 43, d*35-.25, 76);
      rod(ink, 5, d*26, 55, d*30, 64);
      rod(b.goldDark, 4, d*26, 55, d*30, 64);
      rod(b.goldBright, 2.5, d*26-.5, 55, d*30-.5, 64);
      rod(ivory, .8, d*26-1, 55, d*30-1, 64);
      pivot(d*30,64); pivot(d*32,69);
      shoe(d*35, false);
    }
    box(ink, -13, 55, 26, 5);
    box(b.metalBase, -11, 58, 22, 1);
    face(ink, [-5,58, 5,58, 6,64, 9,70, -9,70, -6,64]);
    face(b.metalDark, [-4,60, 4,60, 7,68, -7,68]);
    face(b.metalLight, [-4,60, -1,60, -2,68, -7,68]);
    for (var k = 0; k < 4; k++) box(b.metalBase, -5-k/2, 61+k*2, 10+k, .75);
    box(b.goldDark, -8, 68, 16, 1);
    box(b.goldPale, -8, 68, 5, 1);

    // Quilted foil. The folds are hand placed, so the same light catches
    // the top-left edge of a crease and falls into its dark underside.
    face(ink, [-26,40, 26,40, 24,55, 16,58, -17,58, -25,55]);
    face(b.goldDark, [-25,41, 25,41, 23,54, 16,57, -17,57, -24,54]);
    box(b.goldBase, -17, 42, 32, 14);
    face(b.goldBright, [-24,42, -18,43, -21,49, -24,54]);
    face(b.goldPale, [-24,43, -21,44, -22,49]);
    face(b.woodDark, [-21,49, -17,44, -18,54]);
    face(b.goldBase, [-21,50, -17,56, -24,53]);
    face(b.goldPale, [-21,50, -20,54, -24,53]);
    face(b.goldBright, [-17,43, 4,42, -6,49, -16,54]);
    face(ivory, [-15,43, -5,43, -10,45]);
    face(b.goldPale, [-6,43, -11,54, -13,50]);
    face(b.goldDark, [-5,45, -7,54, -12,56]);
    face(b.goldPale, [0,42, 13,43, 8,46]);
    face(b.woodDark, [11,46, 15,43, 13,54]);
    face(b.goldBright, [12,48, 15,54, 4,55]);
    face(b.goldPale, [6,54, 8,53, 12,55]);
    face(b.goldBright, [-12,56, -4,52, 2,56]);
    face(b.woodDark, [16,42, 24,42, 21,47, 16,55]);
    face(b.goldBase, [16,43, 22,45, 18,48]);
    face(b.goldPale, [16,43, 21,45, 17,45]);
    face(b.woodDark, [18,56, 23,48, 23,54]);
    for (var s = -1; s <= 1; s += 2) {
      box(b.woodDeep, s*16-1, 41, 2, 16);
      box(b.goldPale, s*16-1, 43, .8, 11);
      pivot(22*s, 44);
    }
    // Three sample bays. The individual lamps below are driven by rescues.
    box(ink, -5, 45, 16, 9);
    box(b.metalLight, -5, 45, 16, 1);
    box(b.metalDark, -4, 46, 14, 7);
    for (var n = 0; n < 3; n++) {
      box(ink, -3+n*4, 47, 4, 5);
      box(b.metalBase, -3+n*4, 51, 3, 1);
    }
    // Ladder between the near landing gear and the back leg.
    for (var i = 0; i < 9; i++) {
      box(ink, -12-i*.5, 45+i*3.5, 7, 2);
      box(b.metalPale, -12-i*.5, 45+i*3.5, 7, .9);
    }
    for (var j = -13; j <= -6; j += 7) {
      rod(ink, 2.5, j, 40, j-5, 74);
      rod(b.cream, 1, j-.3, 40, j-5.3, 74);
    }

    // Radio hinge, instrument aerial and pressure vessels.
    rod(ink, 3, -5, 18, -10, 10);
    rod(b.metalPale, 1.5, -5.5, 18, -10.5, 10);
    pivot(-8,13);
    box(b.metalBase, -11, 10, 3, 3);
    box(b.metalPale, -10, 11, 1, 3);
    box(ink, 11, 3, 2, 19); box(b.metalPale, 11, 4, 1, 15);
    box(b.metalLight, 7, 8, 10, 1); box(b.cream, 10, 11, 4, 1);
    box(ink, 10, 2, 4, 4); box(b.redDeep, 11, 3, 2, 2);
    box(ink, -5, 13, 12, 5); box(b.metalLight, -4, 14, 10, 2);
    box(b.cream, -4, 14, 10, 1);
    for (var side = -1; side <= 1; side += 2) {
      var x = side*20;
      box(ink, x-2, 21, 4, 5);
      box(b.metalPale, x-1.5, 22, 3, 2);
      box(b.goldDark, x-1, 24, 2, 2);
      face(ink, [x-5,27, x-2,24, x+2,24, x+5,27, x+5,39, x-5,39]);
      box(b.metalBase, x-4, 27, 8, 11);
      box(b.metalLight, x-2, 25, 4, 2);
      box(side < 0 ? ivory : b.metalPale, x-3, 26, 3, 12);
      box(b.stonePale, x, 26, 2, 12);
      box(b.redDark, x-4, 30, 8, 3);
      box(b.redBright, x-3, 30, 2, 3);
      box(ink, x-5, 36, 10, 2);
      box(b.goldBright, x-5, 36, 6, 1);
      box(ink, x+side*6-2, 32, 4, 5);
      box(b.metalLight, x+side*6-2, 32, 3, 1);
      box(b.goldDark, x+side*6-1, 33, 2, 3);
    }

    // Sloping ivory pressure cabin, two blue panes and the old boat name.
    face(ink, [-19,26, -11,15, 10,15, 19,23, 18,39, -18,39]);
    face(b.cream, [-18,26, -10,16, 10,16, 18,23, 17,38, -17,38]);
    face(ivory, [-18,26, -10,16, 10,16, 13,19, -8,19, -17,30]);
    face(b.stonePale, [9,16, 18,23, 17,37, 11,33, 13,22]);
    face(b.metalLight, [15,22, 18,24, 17,37, 14,36]);
    box(b.redDark, -17, 30, 34, 8);
    box(b.redBase, -17, 30, 29, 7);
    box(b.redBright, -17, 30, 30, 1);
    face(ink, [-15,27, -9,19, -3,19, -3,27, -6,29, -15,29]);
    face(ink, [-1,19, 6,19, 12,26, 12,29, 2,29, -1,27]);
    face(b.waterBase, [-13,27, -8,20, -4,20, -4,26, -7,28, -13,28]);
    face(b.waterBase, [0,20, 5,20, 11,27, 4,27, 0,26]);
    face(b.metalDark, [-13,27, -4,23, -4,26, -7,28, -13,28]);
    face(b.metalDark, [0,23, 9,25, 11,28, 3,28, 0,26]);
    face(b.waterLight, [-9,21, -6,20, -11,25, -12,25]);
    face(b.waterLight, [1,20, 5,20, 7,23, 3,22]);
    box(b.waterFoam, -9, 21, 3, 1);
    box(b.waterFoam, 1, 20, 2, 1);
    box(b.goldPale, -10, 27, 3, 1);
    box(b.goldPale, 3, 27, 2, 1);
    // Six 3 by 5 paint stencils stay crisp when the player zooms out.
    var name = [0x79cf, 0x4927, 0x5b6f, 0x7497, 0x7927, 0x79a7];
    for (var a = 0; a < name.length; a++) {
      for (var p = 0; p < 15; p++) {
        if (name[a] & (1 << (14 - p))) box(ivory, -13+4*a+p%3, 31+Math.floor(p/3), 1, 1);
      }
    }
    for (var r = -16; r <= 14; r += 30) {
      box(b.redDeep, r, 33, 1, 2); box(b.cream, r, 33, 1, 1);
    }
    box(ink, -27, 38, 54, 5);
    box(b.metalBase, -26, 39, 52, 3);
    box(b.metalPale, -26, 39, 52, 1);
    for (var bolt = -24; bolt <= 24; bolt += 6) {
      box(b.metalDark, bolt, 40, 2, 2);
      box(b.cream, bolt, 40, 1, 1);
    }
    box(b.goldPale, -15, 39, 10, 1);
    return plate;
  }

  function lunarBeacon(x, y, color, radius) {
    var a = ctx.globalAlpha;
    var glow = ctx.createRadialGradient(x, y, 0, x, y, radius);
    glow.addColorStop(0, color);
    glow.addColorStop(1, 'transparent');
    ctx.fillStyle = glow;
    ctx.globalAlpha = a * .4;
    ctx.fillRect(x-radius, y-radius, 2*radius, 2*radius);
    ctx.globalAlpha = a;
    ctx.fillStyle = color;
    ctx.fillRect(x-1.5, y-1.5, 3, 3);
    ctx.fillStyle = BLD.waterFoam;
    ctx.fillRect(x-1, y-1, 1.5, 1.5);
  }

  function drawLunarLander(x, y, t, rescued) {
    if (!lunarLanderHull) lunarLanderHull = lunarBuildLander();
    ctx.save();
    ctx.translate(x, y-78);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = 'rgba(10,14,28,.28)';
    ctx.beginPath(); ctx.ellipse(17,78,57,2.7,0,0,Math.PI*2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(8,78,44,1.4,0,0,Math.PI*2); ctx.fill();
    ctx.drawImage(lunarLanderHull, -42, 0, 84, 79);

    // The feed and reflector travel together on a stepped azimuth gear.
    ctx.save();
    ctx.translate(-10, 10);
    ctx.rotate(-.6 + .035 * Math.round(3 * Math.sin(t * .58)));
    ctx.strokeStyle = BLD.outline; ctx.lineWidth = 1.5;
    ctx.fillStyle = BLD.metalPale;
    ctx.beginPath();
    ctx.moveTo(-9,-4); ctx.quadraticCurveTo(0,7,9,-4);
    ctx.closePath(); ctx.stroke(); ctx.fill();
    ctx.fillStyle = BLD.cream;
    ctx.beginPath(); ctx.ellipse(0,-4,9,1.7,0,0,Math.PI*2); ctx.fill();
    ctx.fillStyle = BLD.metalBase;
    ctx.fillRect(-.5,-9,1,6);
    ctx.fillStyle = BLD.goldBright; ctx.fillRect(-1.5,-10,3,2);
    ctx.fillStyle = BLD.metalBase; ctx.fillRect(-1,0,2,2);
    ctx.restore();
    if (t%1 < .33) lunarBeacon(12, 4, BLD.redBright, 8);
    for (var i = 0; i < 3; i++) {
      if (i < rescued) lunarBeacon(-1.5+4*i, 49, BLD.waterLight, 7);
      else {
        ctx.fillStyle = i === rescued && t%1 < .45 ? BLD.warmGlow : BLD.redDeep;
        ctx.fillRect(-3+4*i, 48, 3, 2);
      }
    }
    ctx.restore();
  }

  function drawLunarMast(x, y, t, color, found) {
    ctx.save();
    ctx.translate(x, y);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = 'rgba(10,14,28,.36)';
    ctx.beginPath(); ctx.ellipse(5,0,14,1.3,0,0,Math.PI*2); ctx.fill();
    for (var i = -1; i <= 1; i++) {
      ctx.beginPath(); ctx.moveTo(0,-14); ctx.lineTo(i*8,-1);
      ctx.strokeStyle = BLD.outline; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.strokeStyle = i < 1 ? BLD.cream : BLD.metalLight;
      ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = BLD.metalDark; ctx.fillRect(i*8-2,-2,4,2);
      ctx.fillStyle = BLD.goldBright; ctx.fillRect(i*8-2,-2,3,1);
    }
    ctx.fillStyle = BLD.outline; ctx.fillRect(-1.5,-35,3,23);
    ctx.fillStyle = BLD.metalPale; ctx.fillRect(-1,-35,1,19);
    ctx.fillStyle = BLD.metalBase; ctx.fillRect(-5,-30,10,1); ctx.fillRect(-3,-27,6,1);
    ctx.fillStyle = BLD.cream; ctx.fillRect(-5,-31,9,1);
    ctx.fillStyle = BLD.outline; ctx.fillRect(-5,-22,10,10);
    ctx.fillStyle = BLD.goldBase; ctx.fillRect(-4,-21,8,8);
    ctx.fillStyle = BLD.goldPale; ctx.fillRect(-4,-21,8,1);
    ctx.fillStyle = BLD.metalDark; ctx.fillRect(-3,-19,6,5);
    ctx.fillStyle = color;
    if (found) ctx.fillRect(-2,-17,4,1);
    else for (var j = 0; j < 3; j++) ctx.fillRect(-2+j*1.5,-16-j,1,1+j);
    if (found || (t+Math.abs(x*.017))%1 < .42) lunarBeacon(0,-35,color,found ? 5 : 11);
    else { ctx.fillStyle = BLD.metalLight; ctx.fillRect(-1.5,-36.5,3,3); }
    ctx.restore();
  }
