  // The actual cutter is also the shop illustration. Each layer of a head
  // is a die cut on a ten-unit radius. Stamp matching teeth into one path
  // per colour once, so a turning crown needs no per-tooth state or gradients.
  var drillHeadDies = [];
  function buildDrillHead(level) {
    var layers = [], silhouette = new Path2D();
    function stamp(colour, path, count) {
      var shape = typeof path === 'string' ? new Path2D(path) : path;
      if (count > 1) {
        var ring = new Path2D();
        for (var n = 0; n < count; n++) {
          var angle = n * Math.PI * 2 / count, c = Math.cos(angle), s = Math.sin(angle);
          ring.addPath(shape, {a:c, b:s, c:-s, d:c, e:0, f:0});
        }
        shape = ring;
      }
      if (!layers.length) silhouette.addPath(shape);
      layers.push({colour:colour, shape:shape});
    }
    function teeth(colour, path, count) {
      stamp(colour, path, count);
      silhouette.addPath(layers[layers.length - 1].shape);
    }
    function disc(colour, radius, x, y, count) {
      var p = new Path2D();
      p.arc(x || 0, y || 0, radius, 0, Math.PI * 2);
      stamp(colour, p, count);
    }
    // Leave one unmistakable index on each rotor. At the size of a field
    // sprite, a perfect ring of identical teeth can appear to turn backwards.
    var iron = '#11171a';
    if (level === 1) {
      // Seven old cast flutes, bright where the lip has worn through the
      // oxide. A single hammered brass repair plate takes the leading tooth.
      disc('#1b1716',6.65);
      disc('#69422d',5.9);
      teeth('#191815','M2.4 -1.8L8.8 -4.6L9.9 -1.35L8.05 1.43L3.4 2.3Z',7);
      stamp('#85877b','M2.5 -1.1L8.52 -3.7L9.22 -1.27L7.64 1L3.7 1.8Z',7);
      stamp('#48483e','M2.5 -1.1L8.35 -1.5L7.64 1L3.7 1.8Z',7);
      stamp('#e1d5ae','M8.52 -3.7L9.22 -1.27L7.64 1L7.35 -.5L7.95 -1.5L7.48 -2.24Z',7);
      stamp('#9e5a30','M4.5 -.2L6.8 -.56L6.1 .37L5.9 1.16L4.6 1.35Z',7);
      stamp('#c3803c','M3.2 -1.36L8.52 -3.7L9.22 -1.27L7.64 1L4.2 1.45Z');
      stamp('#ffe1a2','M7.15 -3.08L8.52 -3.7L9.22 -1.27L8.35 -.09Z');
      disc('#251a12',0.54,5.9,-0.9);
      disc('#b07741',4.45);
      disc('#252523',3.78);
      disc('#8a7b61',0.43,3,0,7);
      disc('#070c0c',2.42);
      stamp('#afa995','M-1.58 0L-.79 -1.35H.79L1.58 0L.79 1.35H-.79Z');
      stamp('#eee6ce','M-1.58 0L-.79 -1.35H.79L1.58 0Z');
    } else if (level === 2) {
      // A shop-ground wheel with square shoulders and relieved pockets.
      disc(iron,7.95);
      teeth(iron,'M4.8 -2.3L9.21 -3.28L9.94 -.94L9.65 2.13L5 2.1Z',8);
      stamp('#869da6','M5 -1.9L8.82 -2.6L9.33 -.8L9 1.5H5Z',8);
      stamp('#e6f1eb','M5.3 -1.7L8.82 -2.6L9.33 -.8L7.7 -.22Z',8);
      stamp('#b4cbcd','M7.7 -.22L9.33 -.8L9 1.5H8Z',8);
      disc('#233337',6.96);
      disc('#83999d',6.3);
      stamp('#243739','M4.44 -1.11L5.83 -1.55L5.94 .56L4.4 1.07Z',8);
      stamp('#ed932e','M4.23 -1.98L8.82 -2.6L9.33 -.8L9 1.5H4.23Z');
      stamp('#ffe3a8','M7.3 -2.35L8.82 -2.6L9.33 -.8L7.62 -.5Z');
      disc('#172021',4.34);
      disc('#526466',3.65);
      stamp('#c87d2e','M-2.96 0L-1.48 -2.57H1.48L2.96 0L1.48 2.57H-1.48Z');
      stamp('#ffcc76','M-2.96 0L-1.48 -2.57H1.48L2.96 0L1.26 .9H-1.5Z');
      disc('#372b1a',1.18);
    } else if (level === 3) {
      // Replaceable carbide inserts sit in five deep, swept chip gullets.
      disc('#101e1b',6.42);
      disc('#65776c',5.74);
      teeth('#0b1617','M1.2 -3.4Q5.2 -6.7 8.23 -5.6L9.99 0L7.16 2.36L6.45 1.85L4.58 3.8L1.5 2.7Z',5);
      stamp('#5f7673','M1.8 -3.1Q5.2 -5.75 7.95 -4.94L7.83 -.28L4.25 2.8L1.89 1.8Z',5);
      stamp('#c3d5c4','M2.3 -3.24Q5 -5.63 7.95 -4.94L6.4 -3.65L3 -2.35Z',5);
      stamp('#d28a35','M5.18 -3.7L7.95 -4.94L9.33 -.26L6.98 1.56Z',5);
      stamp('#ffd875','M5.18 -3.7L7.95 -4.94L9.33 -.26L6.62 -.55Z',5);
      stamp('#fff3c2','M7.02 -4.53L7.95 -4.94L9.33 -.26L8.36 .48Z',5);
      disc('#483923',.81,7.28,-1.93,5);
      disc('#ffe29f',.34,7.2,-2.1,5);
      stamp('#eb7640','M2.64 -3.48L5.65 -4.58L4.67 -2.31L2.45 -1.42Z');
      disc('#111b18',4.02);
      disc('#93af99',3.26);
      disc('#304a43',2.52);
      disc('#f4c474',1.33);
    } else if (level === 4) {
      // Four forged tungsten jaws. Each pair of heavy silver lands has a
      // central kerf to clear grit and an orange witness stripe on the clamp.
      disc('#0e1418',7.9);
      disc('#4c5255',7.25);
      teeth('#0b1215','M1.7 -3.72L6.1 -5.08L8.94 -4.42L9.96 -.84L9.03 0L9.96 .84L8.94 4.42L6.1 5.08L1.7 3.72Z',4);
      stamp('#49515b','M3 -2.6L5.4 -4.07H7.53L8.73 -.1L7.53 4.07H5.4L3 2.6Z',4);
      stamp('#bfcbd0','M6.51 -3.99L8.4 -3.78L9.2 -1.1L8.3 -.36H6.74Z',4);
      stamp('#eff1e7','M6.51 -3.99L8.4 -3.78L9.2 -1.1L8.05 -1.53Z',4);
      stamp('#879296','M6.74 .36H8.3L9.2 1.1L8.4 3.78L6.51 3.99Z',4);
      stamp('#d9dfd7','M8.3 .36L9.2 1.1L8.4 3.78L7.29 3.9Z',4);
      stamp('#ed7530','M4.37 -3.25L5.65 -3.95V3.95L4.37 3.25Z',4);
      stamp('#ffcb69','M4.37 -3.25L5.65 -3.95V-1.3L4.37 -.68Z',4);
      disc('#111518',4.83);
      disc('#8c9b9e',4.1);
      disc('#253136',3.43);
      disc('#101519',.54,2.17,1.32,4);
      stamp('#fda449','M.88 -1.4L3 -1.35L4.25 .05L3 1.35L.88 1.4Z');
      disc('#15181b',1.94);
      disc('#c0cbce',1.32);
      stamp('#555c60','M-1.31 0H1.31L.64 1.1H-.64Z');
    } else if (level === 5) {
      // Bright diamond tables with faceted shoulders in gold-tipped seats.
      disc('#111819',8.17);
      disc('#99774b',7.61);
      teeth('#101518','M3.8 -2L6.75 -3.4L9.15 -2.53L10 0L9.15 2.53L6.75 3.4L3.8 2Z',6);
      stamp('#d6a456','M3.68 -1.66L6 -2.66L7.13 -.2L6 2.66L3.68 1.66Z',6);
      stamp('#58b8cd','M5.59 0L6.52 -2.53L8.68 -2L9.36 0L8.68 2L6.52 2.53Z',6);
      stamp('#ddffff','M5.59 0L6.52 -2.53L8.68 -2L7.37 -.28L6.52 2.53Z',6);
      stamp('#8de6f1','M7.37 -.28L8.68 -2L9.36 0L8.68 2Z',6);
      stamp('#4694b1','M6.52 2.53L7.37 -.28L8.68 2Z',6);
      stamp('#ffffff','M6.71 -.26L7.55 -1.44L8.53 -.18L7.64 1.14Z',6);
      disc('#202825',5.28);
      disc('#e2b569',4.61);
      disc('#3d555b',3.64);
      disc('#101a20',2.9);
      disc('#413525',.51,4.04,0,6);
      stamp('#fff1b0','M3.3 -.87L5.27 -1.21L6.27 0L5.27 1.21L3.3 .87Z');
      stamp('#85e1ed','M0 -2.08L1.95 0L0 2.08L-1.95 0Z');
      stamp('#eeffff','M0 -2.08L1.95 0L-.23 -.15L-1.95 0Z');
    } else if (level === 6) {
      // Split electrodes with a continuous blue-white arc suspended between
      // the violet shoes. The energy stays on the cutter even in darkness.
      disc('#130e24',7.32);
      disc('#884eda',6.9);
      disc('#2f1e57',6.12);
      teeth('#100e22','M1 -2.1L5.22 -4.1L7.82 -4.01L9.78 -2.03L9.66 2.53L7.82 4L4.77 3.9L1 2Z',5);
      stamp('#8948bc','M2.2 -1.29L5.49 -3.5L7.61 -3.42L8.9 -1.99L5.23 -.55Z',5);
      stamp('#cf8df9','M3.32 -2.01L5.49 -3.5L7.61 -3.42L8.9 -1.99L6.39 -2.36Z',5);
      stamp('#662aaa','M2.21 1.34L5.44 3.38L7.48 3.33L9 1.98L5.4 .58Z',5);
      stamp('#bf6cf7','M4.88 1.79L7.26 2.02L9 1.98L7.48 3.33Z',5);
      stamp('#1abce8','M4 -.04L7.46 -1.05L8.94 -2.72Q10 0 8.94 2.72L7.46 .98Z',5);
      stamp('#c0feff','M5.07 0L8.51 -.65L8.94 -2.72Q9.84 .48 8.94 2.72L8.16 .76Z',5);
      disc('#c77aff',4.21);
      disc('#180e2d',3.52);
      stamp('#6af4ff','M0 -2.83L1.4 -1.04L2.71 .89L.01 2.85L-2.7 .89L-1.37 -1.04Z');
      stamp('#5a287f','M0 -1.69L1.53 .4L0 1.76L-1.55 .4Z');
      disc('#fff7ff',.79);
      stamp('#fce0ff','M2.71 -2.12L5.49 -3.5L7.61 -3.42L5.6 -2.27Z');
    } else {
      // Three swept helical flutes around an open black core. A narrow
      // winding on only one flute carries the timing mark around the ring.
      disc('#07171b',7.46);
      teeth('#081519','M-1 -1Q1 -11 9.18 -3.91Q10.3 -.6 9.05 3.94Q8.32 5.61 6.94 7.18L5.2 5.84Q7.7 1.3 3.84 -.81L.89 3.71Z',3);
      stamp('#135560','M.5 -.14Q1.83 -9.36 8.55 -3.69Q10.13 1.52 7.27 6.33L6.16 5.36Q8.37 -.1 3.33 -1.63Z',3);
      stamp('#32c6bb','M.6 -.51Q2.76 -8.11 8.55 -3.69Q9.37 -1.36 8.88 1.67Q7.77 -4.19 3.84 -2.16Z',3);
      stamp('#b6ffdf','M2.05 -2.36Q5.4 -7.02 8.55 -3.69Q10.13 1.52 7.27 6.33L6.93 5.61Q9.37 -5.38 4.35 -3.5Z',3);
      stamp('#239691','M5.4 -3Q9.57 -2.48 7.18 5.1L6.32 5.37Q8.14 .23 5.4 -3Z',3);
      stamp('#ffd487','M1.78 -2.51Q3.94 -7.52 8.13 -4.27Q4.1 -6.15 2.78 -1.63Z',3);
      stamp('#f4ae53','M7.21 3.49L8.91 3.95L7.48 6.41L6.1 5.53Z');
      disc('#08171d',4.87);
      disc('#13867f',4.21);
      disc('#9dffda',3.72);
      disc('#071419',3.1);
      disc('#02060a',2.61);
      stamp('#28615c','M-2.14 .09Q-1.96 -2.21 .58 -2.07Q-1.13 -1.68 -2.14 .09Z');
      stamp('#b6e4c9','M-1.92 -.91L-1.11 -1.87L-.82 -1.32Z');
      stamp('#fec67f','M2.18 -3.07L3.74 -2.4L4.56 -.06L3.97 1.48L2.92 1.57Q3.93 -1.47 2.18 -3.07Z');
    }
    return {layers:layers, silhouette:silhouette};
  }

  function drawDrillHead(g, level, x, y, radius, spin, armAngle) {
    var die = drillHeadDies[level] || (drillHeadDies[level] = buildDrillHead(level));
    var layers = die.layers;
    g.save();
    g.translate(x, y);
    g.rotate(spin);
    g.scale(radius / 10, radius / 10);
    for (var i = 0; i < layers.length; i++) {
      g.fillStyle = layers[i].colour;
      g.fill(layers[i].shape);
    }
    // One fixed reflection for the whole casting, independent of the
    // rotation and the orientation of the supporting arm.
    var bearing = 1.07 - spin - (armAngle || 0);
    var u = Math.cos(bearing) * 10, v = Math.sin(bearing) * 10;
    var light = g.createLinearGradient(-u, -v, u, v);
    light.addColorStop(0, 'rgba(255,249,218,0.04)');
    light.addColorStop(0.22, 'rgba(255,251,223,0.19)');
    light.addColorStop(0.40, 'rgba(255,249,218,0)');
    light.addColorStop(0.79, 'rgba(6,13,23,0.31)');
    light.addColorStop(1, 'rgba(23,27,37,0.09)');
    g.globalAlpha *= level >= 6 ? 0.45 : 1;
    g.fillStyle = light;
    g.fill(die.silhouette);
    g.restore();
  }

  // From the clevis to the axle in the arm's own frame. The sleeve can
  // telescope completely behind the wheel on a near wall. Never move the
  // axle outwards to make extra room for a decorative part.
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
