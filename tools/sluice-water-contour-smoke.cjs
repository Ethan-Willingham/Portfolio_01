// Run with PLAYWRIGHT_MODULE and CHROME set if they are not on the default paths.
// DUMP may point outside the repository for screenshots. Test hooks are served
// only by this local harness, never included in the shipped game.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const cp = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(__dirname, '..');
const probe = `
window.__waterContourTest = {
  stop: function () {
    if (gameRafId) demoActivity.cancelFrame(gameRafId); gameRafId = 0;
    gamePaused = false; introPhase = 'done'; devMode = false;
    lightTune.enabled = 0;
    document.body.classList.add('gm-fs');
    document.body.appendChild(document.querySelector('.game-wrapper'));
    var css = document.createElement('style');
    css.textContent = '#game-intro,#game-pause,.game-header,#gm-perf-badge,#gm-pause-btn{display:none!important}';
    document.head.appendChild(css); resize();
    if (liquidWGPU && liquidWGPU.renderActive) liquidWGPU.renderCtx.configure({
      device: liquidWGPU.device, format: liquidWGPU.renderFormat, alphaMode: 'premultiplied',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC
    });
    return { gpu: !!(liquidWGPU && liquidWGPU.renderActive), version: GAME_VERSION };
  },
  stream: function (brine) {
    // A thin horizontal jet losing pressure, then a genuine gap and one
    // detached drop. Draw the same particles at two camera offsets.
    var g = liquidWGPU, x0 = 80 * TILE;
    var view = Object.assign(g.liquid.getView(), {
      camX: x0, camY: 0, dpws: 4, snowLight: 1, airborneSnow: null, workLamp: null, glintTime: 0, windTravel: 0
    });
    liquidCount = liquidOps.length = 0; liquidOpsOverflow = true; liquidMutationSeq++;
    // Across the air hose plume, adjacent low-pressure rows travel almost
    // vertically. Stretched individual drops leave stripes between rows.
    if (brine) {
      for (var x=8; x<=68; x+=3.75) for (var y=6; y<=18; y+=4) {
        liquidDensity[addLiquidParticle(2,x0+x,y,-45,-155,0)] = .18 * LIQUID_DENSITY;
      }
    } else {
      for (var i = 0; i <= 24; i++) {
        var id = addLiquidParticle(0, x0 + 8 + i * 2.5, 12, 115, 0, 0);
        liquidDensity[id] = LIQUID_DENSITY * (1 - i / 24);
      }
    }
    liquidDensity[addLiquidParticle(brine ? 2 : 0, x0 + 79, 12, 115, 0, 0)] = 0;
    g.uploadParticles();
    var strip = document.createElement('canvas');
    strip.width = 340; strip.height = 1;
    var ctx = strip.getContext('2d', { willReadFrequently: true });
    return [0, 0.125].map(function (dx) {
      view.camX = x0 + dx;
      g.draw(view);
      ctx.clearRect(0, 0, strip.width, 1);
      ctx.drawImage(g.renderCanvas, 0, -48);
      var pixels = ctx.getImageData(0, 0, strip.width, 1).data;
      var minAlpha = 255, maxBlue = 0, gap = 0;
      for (var x = 32; x <= 272; x++) {
        minAlpha = Math.min(minAlpha, pixels[x * 4 + 3]);
        maxBlue = Math.max(maxBlue, pixels[x * 4 + 2] - pixels[x * 4 + 1]);
      }
      for (x = 288; x < 300; x++) gap = Math.max(gap, pixels[x * 4 + 3]);
      return { minAlpha: minAlpha, maxBlue: maxBlue, gap: gap, drop: pixels[316 * 4 + 3] };
    });
  },
  crest: function () {
    // Lift one narrow crest over a full pool. A change at the lip must
    // not paint a column through the otherwise identical body underneath.
    var g = liquidWGPU, x0 = 80 * TILE, y0 = 32;
    var view = Object.assign(g.liquid.getView(), {
      camX:x0, camY:0, dpws:3, creekY:16, snowLight:1, airborneSnow:null, workLamp:null, glintTime:0, windTravel:0
    });
    var cv = document.createElement('canvas');
    cv.width = 330; cv.height = 330;
    var layer = cv.getContext('2d', {willReadFrequently:true});
    function row(y, x1, x2) {
      for (var x=x1; x<x2; x+=1.25) {
        var index = addLiquidParticle(0, x0+x, y, 0, 0, 0);
        liquidDensity[index] = LIQUID_DENSITY;
      }
    }
    function draw() {
      g.uploadParticles(); g.draw(view);
      layer.clearRect(0,0,330,330); layer.drawImage(g.renderCanvas,0,0);
      return layer.getImageData(0,0,330,330).data;
    }
    var reflect = g.liquid.getReflection;
    try {
      // Isolate transmitted colour from any separate scene reflection.
      if (reflect) g.liquid.getReflection = function () {return null;};
      liquidCount = liquidOps.length = 0; liquidOpsOverflow = true; liquidMutationSeq++;
      for (var y=y0; y<=108; y+=1.25) row(y,5,105);
      var flat=draw();
      for (y=y0-1.25; y>10; y-=1.25) row(y,46.25,55);
      var peak=draw();
      var delta=0;
      for (y=3*(y0+6); y<300; y++) for (var x=120; x<186; x++) {
        var offset=4*(330*y+x);
        for (var i=0; i<4; i++) delta=Math.max(delta,Math.abs(peak[offset+i]-flat[offset+i]));
      }
      function at(y,c) { return 4*(330*(y*3)+150)+c; }
      return { delta:delta, crest:peak[at(20,3)]-flat[at(20,3)], body:flat[at(65,3)],
        gradient:flat[at(39,1)]-flat[at(98,1)] };
    } finally {
      if (reflect) g.liquid.getReflection = reflect;
    }
  },
  optics: function () {
    var g=liquidWGPU, x0=80*TILE, y0=-110;
    var view=Object.assign(g.liquid.getView(), {
      camX:x0, camY:y0, dpws:3, airborneSnow:null, workLamp:null, snowLight:1, glintTime:0, windTravel:0
    });
    var strip=document.createElement('canvas');
    strip.width=555; strip.height=630;
    var layer=strip.getContext('2d',{willReadFrequently:true});
    var source=g.mainCanvas.getContext('2d');
    var original=g.liquid.getReflection;
    var testWorld={};
    function parcel(m,x,y,v) {
      var i=addLiquidParticle(m,x+x0,y+y0,v,0,0);
      liquidDensity[i]=LIQUID_DENSITY;
    }
    function read(color) {
      source.fillStyle=color; source.fillRect(0,0,canvas.width,canvas.height);
      g.draw(view);
      layer.clearRect(0,0,555,630); layer.drawImage(g.renderCanvas,0,0);
      return layer.getImageData(0,0,555,630).data;
    }
    source.save(); source.resetTransform();
    try {
      // Project a changing test card into the same water, with an air
      // pocket under the rig and two high-pressure jets above the pool.
      g.liquid.getReflection=function(){
        return {world:testWorld,time:0,x:0,y:0,pulse:0,rigX:x0+90,rigY:y0+139,wet:1,speed:140};
      };
      liquidCount=liquidOps.length=0; liquidOpsOverflow=true; liquidMutationSeq++;
      for(var x=8;x<174;x+=1.25) {
        for(var y=128;y<205;y+=1.25) {
          if(y<151 && Math.abs(x-90)<11)continue;
          // One cutaway holds brine, fresh water and non-water minerals.
          parcel(x<108?2:x<132?0:x<152?3:4,x,y,0);
        }
        for(var j=0;j<2;j++){
          parcel(0,x,35+1.25*j,175);
          parcel(2,x,65+1.25*j,175);
        }
      }
      g.uploadParticles();
      return [0,.167].map(function(offset) {
        view.camX=x0+offset; view.camY=y0+offset;
        var hot=read('#ff9012'), cold=read('#1a37ff');
        function area(l,t,r,b) {
          var wet=0, delta=0;
          for(var y=t*3;y<b*3;y++)for(var x=l*3;x<r*3;x++) {
            var p=(555*y+x)*4;
            if(hot[p+3]<80) continue;
            wet++; delta+=Math.max(Math.abs(hot[p]-cold[p]),Math.abs(hot[p+2]-cold[p+2]));
          }
          return [wet,Math.round(delta/Math.max(1,wet))];
        }
        // A constant light on calm water may fade with depth. It must
        // not produce bright repeating bands inside the lake. Compare the
        // center of each strip to the rows three world pixels on either side.
        var neutral=read('#525252'), peak=0;
        for(var y=142*3;y<190*3;y++){
          var lift=0;
          for(var x=24*3;x<55*3;x++) {
            var p=(555*y+x)*4+1, step=555*9*4;
            lift+=neutral[p]-.5*(neutral[p-step]+neutral[p+step]);
          }
          peak=Math.max(peak,lift/(31*3));
        }
        // The render switch may change RGB only, even on a moving camera.
        var mirror=g.liquid.getReflection, plain, alphaDelta=0;
        g.liquid.getReflection=function(){return null;};
        try { plain=read('#1a37ff'); } finally { g.liquid.getReflection=mirror; }
        for(var i=3;i<plain.length;i+=4)alphaDelta=Math.max(alphaDelta,Math.abs(plain[i]-cold[i]));
        return {alphaDelta:alphaDelta, water:area(20,32,160,39), brine:area(20,62,160,69), pocket:area(86,131,94,143),
          below:area(85,164,95,174), beside:area(25,164,35,174), fresh:area(114,164,125,174),
          nectar:area(137,164,147,174), lumen:area(156,164,166,174), band:peak};
      });
    } finally {
      source.restore(); g.liquid.getReflection=original;
    }
  },
  settling: function (hz) {
    // Measure the reflected image, independent of the motion of foam.
    // One noisy reading should barely shift a stripe of light. A lasting
    // change should carry it smoothly to the new height at any frame rate.
    var g=liquidWGPU, x0=80*TILE, y0=-110, time=0, worldId={};
    var view=Object.assign(g.liquid.getView(), {
      camX:x0, camY:y0, dpws:3, airborneSnow:null, workLamp:null,
      snowLight:1, glintTime:0, windTravel:0
    });
    var original=g.liquid.getReflection, source=g.mainCanvas.getContext('2d');
    var strip=document.createElement('canvas');
    strip.width=30; strip.height=222;
    var layer=strip.getContext('2d',{willReadFrequently:true});
    function level(top) {
      liquidCount=liquidOps.length=0; liquidOpsOverflow=true; liquidMutationSeq++;
      for(var x=8;x<200;x+=1.25) for(var y=top;y<210;y+=1.25) {
        var i=addLiquidParticle(2,x0+x,y0+y,0,0,0);
        liquidDensity[i]=LIQUID_DENSITY;
      }
      g.uploadParticles();
    }
    function draw() {
      time+=1/hz;
      g.draw(view);
      layer.clearRect(0,0,30,222);
      layer.drawImage(g.renderCanvas,-285,-378);
      var data=layer.getImageData(0,0,30,222).data;
      var mass=0, weighted=0;
      for(var y=53;y<222;y++) for(var x=0;x<30;x++) {
        var value=Math.max(0,data[4*(30*y+x)+1]-80);
        weighted+=y*value; mass+=value;
      }
      return {y:weighted/(3*mass), air:data[4*(30*12+15)+3]};
    }
    source.save(); source.resetTransform();
    try {
      source.fillStyle='#000'; source.fillRect(0,0,canvas.width,canvas.height);
      source.fillStyle='#00ff00'; source.fillRect(0,165,canvas.width,42);
      g.liquid.getReflection=function(){
        return {world:worldId,time:time,x:0,y:0,pulse:0,rigX:x0-100,rigY:y0,wet:0,speed:0};
      };
      level(130);
      var rest=draw().y;
      level(136.25);
      var dip=draw(), peak=Math.abs(dip.y-rest);
      level(130);
      for(var i=0;i<Math.round(.45*hz);i++) peak=Math.max(peak,Math.abs(draw().y-rest));
      level(136.25);
      var prev=rest, move=0, back=0, sample=0;
      for(i=1;i<=Math.round(.6*hz);i++){
        var next=draw().y;
        move=Math.max(move,next-prev); back=Math.max(back,prev-next);
        if(i===Math.round(.1*hz)) sample=next-rest;
        prev=next;
      }
      // A new world must never inherit the previous mine's tilt or motion.
      level(130); worldId={};
      return {hz:hz, spike:peak, step:prev-rest, travel:sample, maxStep:move,
        backward:back, dry:dip.air, reset:Math.abs(draw().y-rest)};
    } finally {
      source.restore(); g.liquid.getReflection=original;
    }
  },
  shelfReflection: function () {
    // A flat pool one tile below the shelf sees another room above the
    // rock on the left and a tall, open chamber on the right. A changing
    // light isolates reflected colour from the water's own gradient.
    this.scene(false, { topGap: 5*TILE, gap: 0 });
    var g=liquidWGPU, original=g.liquid.getReflection, fixture={};
    g.update(1/60); // Upload the same collision grid used while playing.
    var view=Object.assign(g.liquid.getView(), {
      dpws:2, airborneSnow:null, workLamp:null, glintTime:0, windTravel:0
    });
    var source=g.mainCanvas.getContext('2d');
    var strip=document.createElement('canvas');
    strip.width=161; strip.height=1;
    var layer=strip.getContext('2d',{willReadFrequently:true});
    function sample(color) {
      source.fillStyle=color; source.fillRect(0,0,canvas.width,canvas.height);
      g.draw(view);
      layer.clearRect(0,0,strip.width,1);
      layer.drawImage(g.renderCanvas,80-12*TILE,-(12*TILE+30));
      return layer.getImageData(0,0,strip.width,1).data;
    }
    source.save(); source.resetTransform();
    try {
      g.liquid.getReflection=function() {
        return {world:fixture,time:0,x:0,y:0,pulse:0,rigX:0,rigY:0,wet:0,speed:0};
      };
      var light=sample('#fff'), dark=sample('#000');
      function response(x) { return light[x*4]-dark[x*4]; }
      var jump=0;
      for(var x=1;x<strip.width;x++) jump=Math.max(jump,Math.abs(response(x)-response(x-1)));
      // Reflect a tunnel wall into the same pool filled with brine.
      // A near-perfect mirror used to make this sample indistinguishable
      // from dry rock even with a full water column.
      liquidType.fill(2,0,liquidCount);
      liquidOpsOverflow=true; liquidMutationSeq++; g.uploadParticles();
      var salt=sample('#34291f');
      return {blocked:response(0), open:response(160), jump:jump,
        saltBlue:salt[642], saltGreen:salt[641], saltAlpha:salt[643]};
    } finally {
      source.restore(); g.liquid.getReflection=original;
    }
  },
  scene: function (surface, contact) {
    var opts = contact && typeof contact === 'object' ? contact : {};
    var row = surface ? SKY_ROWS : SKY_ROWS + 12, col = 80;
    this.row = row; this.col = col;
    for (var r = Math.max(0, row - 8); r <= row + 15; r++) for (var c = col - 12; c <= col + 24; c++) {
      var open = r >= row && r < row + 8 && c >= col && c < col + 12;
      // A projecting shelf and two stepped basin walls reproduce the report.
      if (r >= row + 2 && r < row + 4 && c < col + 5) open = false;
      if (r >= row + 6 && c >= col + 9) open = false;
      if (opts.cross) open = r >= row && r < row + 3 && c >= col && c < col + 3 && (r === row + 1 || c === col + 1);
      world[r][c] = open || r < SKY_ROWS ? null : { type: 'dirt', hp: ORES.dirt.hp };
    }
    // Sealed dry pocket, one tile away from the water.
    world[row + 4][col + 13] = null;
    terrainChunkCache = {}; terrainChunkCount = 0; terrainWarmupFrames = 10;
    surfacePonds = []; jelloBodies = [];
    liquidCount = 0; liquidOps.length = 0; liquidOpsOverflow = true; liquidMutationSeq++;
    for (var y = row * TILE + (opts.topGap || 8); y < (row + 8) * TILE; y += 1.2) {
      for (var x = col * TILE; x < (col + 12) * TILE; x += 1.2) {
        var gap = opts.gap === undefined ? (contact ? 2.2 : 0) : opts.gap;
        if (!liquidWorldSolidAt(x, y) && !liquidWorldSolidAt(x - gap, y) &&
            !liquidWorldSolidAt(x + gap, y) && !liquidWorldSolidAt(x, y - gap) &&
            !liquidWorldSolidAt(x, y + gap)) addLiquidParticle('water', x, y, 0, 0, 0);
      }
    }
    for (var i = 0; i < liquidCount; i++) {
      liquidDensity[i] = LIQUID_DENSITY; liquidFrozen[i] = 0;
    }
    cam.x = (col - 1) * TILE; cam.y = (row - 1) * TILE;
    if (opts.zoom) { worldScale = opts.zoom; screenW = viewW / worldScale; screenH = viewH / worldScale; }
    player.x = (col + 8) * TILE; player.y = row * TILE + 18;
    if (liquidWGPU && liquidWGPU.renderActive) {
      liquidWGPU.uploadParticles(); liquidWGPU.update(0);
    }
    return { count: liquidCount, row: row, col: col, scale: worldScale, dpr: dpr };
  },
  draw: function () { render(); },
  settle: async function () {
    for (var frame = 0; frame < 120; frame++) {
      liquidWGPU.update(1 / 60);
      if (frame % 15 === 14) await liquidWGPU.device.queue.onSubmittedWorkDone();
    }
  },
  mode: function (mode) {
    liquidWGPU.liquid.getTerrainRenderMask = mode === 'square' ? null : liquidTerrainRenderMask;
    liquidWGPU.setRenderParam('SURFACE_RENDER', mode === 'legacy' ? 0 : 1);
  },
  discovery: function (mode) {
    var row = this.row, col = this.col;
    if (mode === 'sealed') {
      // A surface-connected shaft, separated from the full basin by one wall.
      for (var r = SKY_ROWS; r <= row + 4; r++) world[r][col - 2] = null;
      lightingInit();
      lightTune.enabled = 1;
    } else if (mode === 'breach') {
      world[row + 4][col - 1] = null;
      markTerrainCleared(row + 4, col - 1);
    } else if (mode === 'disable') {
      lightTune.enabled = 0;
    } else if (mode === 'enable') {
      lightTune.enabled = 1;
    } else if (mode === 'reload') {
      lightingInit();
    }
    return { discovered: !!lightArr[(row + 4) * lightCols + col], count: liquidCount };
  },
  pixels: async function () {
    var gpu = liquidWGPU && liquidWGPU.renderActive;
    var w = canvas.width, h = canvas.height, bytes, stride = w * 4;
    if (gpu) {
      liquidWGPU.draw();
      var device = liquidWGPU.device;
      stride = Math.ceil(w * 4 / 256) * 256;
      var buffer = device.createBuffer({ size: stride * h, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      var enc = device.createCommandEncoder();
      enc.copyTextureToBuffer({ texture: liquidWGPU.renderCtx.getCurrentTexture() }, { buffer: buffer, bytesPerRow: stride }, [w, h]);
      device.queue.submit([enc.finish()]); await buffer.mapAsync(GPUMapMode.READ);
      bytes = new Uint8Array(buffer.getMappedRange()).slice(); buffer.unmap(); buffer.destroy();
    } else {
      drawLiquidsWebGL(cam.x - 24, cam.x + screenW + 24, cam.y - 24, cam.y + screenH + 24);
      bytes = new Uint8Array(w * h * 4); liquidGL.readPixels(0, 0, w, h, liquidGL.RGBA, liquidGL.UNSIGNED_BYTE, bytes);
    }
    function alpha(x, y) {
      var sx = Math.floor((x - cam.x) * dpr * worldScale), sy = Math.floor((y - cam.y) * dpr * worldScale);
      if (!gpu) sy = h - sy - 1;
      return sx >= 0 && sx < w && sy >= 0 && sy < h ? bytes[sy * stride + sx * 4 + 3] : -1;
    }
    var m = liquidTerrainRenderMask();
    var maskBytes = m.ctx.getImageData(0, 0, m.canvas.width, m.canvas.height).data;
    function maskAlpha(x, y) { return maskBytes[(y * m.canvas.width + x) * 4]; }
    var blocked = 0, leaking = 0, cutaway = 0, wetCutaway = 0, wet = 0;
    // Probe the actual rasterized cave edge, including both kinds of corner.
    for (var y = (this.row + 1) * TILE; y < (this.row + 8) * TILE; y += 0.5) {
      for (var x = this.col * TILE; x < (this.col + 12) * TILE; x += 0.5) {
        var a = alpha(x, y); if (a < 0) continue;
        var mx = Math.floor(x - m.x), my = Math.floor(y - m.y);
        var solid = maskAlpha(mx, my);
        // Exclude the one-pixel antialias band and fractional screen sample
        // rounding. A fully opaque 3x3 neighbourhood must stay dry.
        if (solid === 255 && liquidWorldSolidAt(x, y) === false) {
          var opaque = true;
          for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) {
            if (maskAlpha(mx + dx, my + dy) !== 255) opaque = false;
          }
          if (opaque) { blocked++; if (a > 8) leaking++; }
        }
        if (solid === 0 && liquidWorldSolidAt(x, y)) { cutaway++; if (a > 100) wetCutaway++; }
        if (a > 100) wet++;
      }
    }
    var contacts = 0, contactGaps = 0, bankGaps = 0, gapSamples = [];
    function maskAt(wx, wy) {
      var x = wx - m.x - 0.5, y = wy - m.y - 0.5;
      var ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
      return (maskAlpha(ix, iy) * (1 - fx) + maskAlpha(ix + 1, iy) * fx) * (1 - fy) +
        (maskAlpha(ix, iy + 1) * (1 - fx) + maskAlpha(ix + 1, iy + 1) * fx) * fy;
    }
    var scale = dpr * worldScale;
    // Full coverage in the creek includes a depth-dependent transmission
    // factor starting at 0.84. Shallow water can be translucent at a wall.
    var creek = gpu && liquidWGPU.renderParamsHost[33] > 0;
    var expectedAlpha = (gpu ? liquidWGPU.renderParamsHost[11] : LIQUID_WATER_ALPHA) * (creek ? 0.84 : 1) * 255;
    for (var sy = 0; sy < h; sy++) for (var sx = 0; sx < w; sx++) {
      var wx = cam.x + (sx + 0.5) / scale, wy = cam.y + (sy + 0.5) / scale;
      if (wx < this.col * TILE - 4 || wx > (this.col + 12) * TILE + 4 ||
          wy < (this.row + 1) * TILE || wy > (this.row + 8) * TILE + 4 || maskAt(wx, wy) > 0.1) continue;
      if (Math.max(maskAt(wx - 5, wy), maskAt(wx + 5, wy), maskAt(wx, wy - 5), maskAt(wx, wy + 5)) < 128) continue;
      contacts++;
      var offset = (gpu ? sy : h - sy - 1) * stride + sx * 4 + 3;
      if (bytes[offset] < expectedAlpha * 0.98) {
        contactGaps++;
        // Ceiling contact may open as water recedes. Only submerged wall
        // and floor seams must stay filled, away from the overhang's rim.
        var ceiling = maskAt(wx, wy - 5) >= 128 ||
          (maskAt(wx - 3.5, wy - 3.5) >= 128 && maskAt(wx - 3.5, wy + 3.5) < 128) ||
          (maskAt(wx + 3.5, wy - 3.5) >= 128 && maskAt(wx + 3.5, wy + 3.5) < 128);
        if (!ceiling) {
          bankGaps++;
          if (gapSamples.length < 8) gapSamples.push({ x: wx - this.col * TILE, y: wy - this.row * TILE, alpha: bytes[offset], expected: expectedAlpha });
        }
      }
    }
    var ceilingAir = 0;
    for (var ay = 2; ay < 10; ay++) for (var ax = 2 * TILE; ax < 10 * TILE; ax++) {
      if (alpha(this.col * TILE + ax, this.row * TILE + ay) > 0) ceilingAir++;
    }
    var ceilingProbes = 0, ceilingFilm = 0;
    for (var cx = 2 * TILE; cx < 10 * TILE; cx++) for (var cy = -4; cy < 5; cy += 0.5) {
      var px = this.col * TILE + cx, py = this.row * TILE + cy;
      if (maskAt(px, py) > 0.1 || maskAt(px, py - 1) < 128) continue;
      ceilingProbes++;
      if (alpha(px, py) > 100) ceilingFilm++;
    }
    var painted = 0;
    for (var py = 0; py < h; py++) for (var px = 0; px < w; px++) {
      if (bytes[py * stride + px * 4 + 3]) painted++;
    }
    return { painted: painted, gapSamples: gapSamples, bankGaps: bankGaps, ceilingFilm: ceilingFilm, ceilingProbes: ceilingProbes, ceilingAir: ceilingAir, contacts: contacts, contactGaps: contactGaps, blocked: blocked, leaking: leaking, cutaway: cutaway, wetCutaway: wetCutaway, wet: wet,
      dry: alpha((this.col + 13.5) * TILE, (this.row + 4.5) * TILE), revision: m.revision };
  },
  ledges: async function () {
    // A drop at each end of a one-tile pillar and one flat-ground control.
    // The lower floor catches both drops, so hiding or deleting them fails.
    var gpu = liquidWGPU && liquidWGPU.simActive, row = SKY_ROWS + 18, y = row * TILE;
    liquidCount = liquidOps.length = 0; liquidOpsOverflow = true; liquidMutationSeq++;
    surfacePonds = []; surfacePondBasins = []; snowReset(true); surfaceWind.current = 0;
    for (var r = row - 4; r <= row + 5; r++) for (var c = 74; c <= 88; c++) {
      world[r][c] = r >= row + 2 || (r >= row && (c === 78 || c === 82))
        ? { type:'dirt', hp:1 } : null;
      invalidateTerrainAround(r, c);
    }
    player.x = 85 * TILE; player.y = y; cam.x = 75 * TILE; cam.y = y - 2 * TILE;
    worldScale = 1; screenW = viewW; screenH = viewH;
    var n = gpu ? 6 : 3;
    for (var i = 0; i < n; i++) {
      var x = (i < 3 ? 78 : 82) * TILE + [0.1, TILE / 2, TILE - 3.4][i % 3];
      addLiquidParticle(i < 3 ? 0 : 5, x, y - 1.1, 0, 0, 3);
    }
    snow.active = snow.mass = n - 3;
    for (var frame = 0; frame < 180; frame++) {
      updateLiquids(1 / 60);
      if (gpu && frame % 12 === 11) await liquidWGPU.device.queue.onSubmittedWorkDone();
    }
    liquidToolSync();
    return { count:liquidCount, rows:Array.from(liquidY.subarray(0,n), function (v) { return (v-y)/TILE; }) };
  },
  wetSoil: function () {
    // A single ledge above two neighbouring stains, one under copper.
    // Read the wet pass alone so fog and mineral sprites cannot hide leaks.
    var row = SKY_ROWS + 16, col = 80, x = col * TILE, y = row * TILE;
    lightTune.enabled = 0;
    rainReset(true);
    for (var r = row-3; r <= row+4; r++) for (var c = col-4; c <= col+4; c++) {
      world[r][c] = r >= row+2 || (r === row && c === col) ? {type:'dirt'} : null;
    }
    world[row+2][col-1] = {type:'copper'};
    world[row+2][col+1] = {type:'stone'};
    for (var n = 0; n < RAIN_DIRT_FULL; n++) {
      rainSoakAt(x-2,y+16);
      rainSoakAt(x-16,y+2*TILE-2);
      rainSoakAt(x+16,y+2*TILE-2);
    }
    rain.time += 2;
    var previous = ctx, cv = document.createElement('canvas');
    cv.width = 5*TILE; cv.height = 4*TILE;
    try {
      ctx = cv.getContext('2d', {willReadFrequently:true});
      ctx.translate(2*TILE-x, -y);
      function sample() {
        ctx.clearRect(x-2*TILE,y,cv.width,cv.height);
        drawRainDamp(row, row+3, col-2, col+2);
        var pixels = ctx.getImageData(0,0,cv.width,cv.height).data;
        return function (dx,dy) {return pixels[(dy*cv.width+2*TILE+dx)*4+3];};
      }
      var a = sample(), edgeJump = 0, hole = 0, rock = 0;
      for (var i = 0; i < TILE; i++) {
        edgeJump = Math.max(edgeJump, Math.abs(a(-TILE,64+i)-a(-TILE-1,64+i)));
        hole = Math.max(hole,a(i,36));
        rock = Math.max(rock,a(TILE+4,64+i));
      }
      world[row][col] = null; rainNoteTile(row,col);
      return {corner:a(0,0), ledge:a(16,16), seam:a(0,80), ore:a(-16,80), hole, rock, edgeJump,
        dug:sample()(16,16)};
    } finally { ctx = previous; }
  },
  cache: function () {
    var first = liquidTerrainRenderMask().revision;
    cam.x += 0.25; cam.y += 0.25;
    var pan = liquidTerrainRenderMask().revision;
    var r = this.row + 3, c = this.col + 4;
    world[r][c] = null; invalidateTerrainAround(r, c);
    var dig = liquidTerrainRenderMask().revision;
    world[r][c] = { type: 'dirt', hp: 1 };
    var restore = liquidTerrainRenderMask().revision;
    return { first: first, pan: pan, dig: dig, restore: restore };
  }
};
`;

async function main() {
  const liquidSource = process.env.LIQUID_REF ? cp.execFileSync('git', ['show', process.env.LIQUID_REF + ':js/liquid-wgpu.js'], { cwd: root, encoding: 'utf8', maxBuffer: 4e6 }) : null;
  const bundle = process.env.SOURCE ? fs.readdirSync(path.join(root, 'js/sluice')).filter(n => /^\d{3}-.*\.js$/.test(n)).sort()
    .map(n => fs.readFileSync(path.join(root, 'js/sluice', n), 'utf8')).join('') : fs.readFileSync(process.env.BUNDLE || path.join(root, 'js/sluice.js'), 'utf8');
  const end = bundle.lastIndexOf('})();'); assert(end > 0);
  const server = http.createServer((req, res) => {
    const name = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    // This fixture has no music dependency, including in sparse checkouts.
    if (name === '/js/audio.js') {
      const audio = fs.readFileSync(path.join(root,'js/audio.js'),'utf8');
      res.setHeader('Content-Type','text/javascript');
      res.end(audio.replace('function loadTrack(name) {', 'function loadTrack(name) { return;'));
      return;
    }
    if (name === '/js/liquid-wgpu.js' && liquidSource) { res.setHeader('Content-Type', 'text/javascript'); res.end(liquidSource); return; }
    if (name === '/js/sluice.js') {
      res.setHeader('Content-Type', 'text/javascript'); res.end(bundle.slice(0, end) + probe + bundle.slice(end)); return;
    }
    const file = path.resolve(root, '.' + name);
    if (!file.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
    res.setHeader('Content-Type', ({'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.m4a':'audio/mp4'})[path.extname(file)] || 'application/octet-stream');
    const stream = fs.createReadStream(file); stream.on('error', () => res.writeHead(404).end()); stream.pipe(res);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME || undefined,
      args: ['--enable-unsafe-webgpu', '--disable-background-timer-throttling'] });
    for (const cpu of [false, true]) {
      const page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
      await page.route('https://www.googletagmanager.com/**', route => route.fulfill({ status: 200, body: '' }));
      const errors = [];
      page.on('pageerror', e => errors.push(String(e)));
      page.on('console', m => { if (m.type() === 'error') errors.push(m.text() + ' ' + m.location().url); });
      const url = 'http://127.0.0.1:' + server.address().port;
      // The shared rain and snow simulation requires the GPU, even on a clear day.
      await page.goto(url + '/grand-motherload.html?dev=1&nosave=1&nopause=1' + (cpu ? '&cpuwater=1&snow=0&rain=0' : ''), { waitUntil: 'load', timeout: 60000 });
      await page.waitForFunction(() => window.__bootErr || (window.__waterContourTest && window.gm && window.SluiceLoading && !window.SluiceLoading.active()), null, { timeout: 60000 });
      assert.ifError(await page.evaluate(() => window.__bootErr || null));
      if (!cpu) await page.waitForFunction(() => window.LiquidWGPU && LiquidWGPU.last && LiquidWGPU.last.renderActive, null, { timeout: 60000 });
      const call = (fn, ...args) => page.evaluate(({ fn, args }) => window.__waterContourTest[fn](...args), { fn, args });
      console.log('Boot', await call('stop'));
      if (!cpu) {
        const crest = await call('crest');
        console.log('Local surface light', crest);
        assert(crest.crest > 100 && crest.body > 125, 'The lifted crest and the submerged sample are visible');
        assert(crest.delta < 3, 'A crest cannot cast a dark column through the pool');
        assert(crest.gradient > 20, 'The pool keeps its broad gradient from the lip to the bed');
        const optics = await call('optics');
        console.log('Moving reflection', optics);
        for (const {alphaDelta, water, brine, pocket, below, beside, fresh, nectar, lumen, band} of optics) {
          assert.equal(alphaDelta,0,'Reflections preserve the silhouette of every liquid');
          assert(band<3,'Uniform light cannot paint bright horizontal bands in the pool');
          assert(fresh[0]>800 && fresh[1]>65,'Fresh water reacts to the changing light');
          for(const [wet, response] of [nectar,lumen]) {
            assert(wet>800 && response<3,'Nectar and lumen retain their own color beside a reflective pool');
          }
          for (const [wet, response] of [water,brine]) {
            assert(wet > 1500 && response < 3, 'Neither jet reflects the test card above the lake');
          }
          assert.equal(pocket[0], 0, 'The open air behind the cab stays clear');
          assert(beside[0] > 800 && beside[1] > 120, 'The open pool reflects the changing scene');
          assert(below[0] > 800 && below[1] > .72*beside[1], 'The image continues below the cab without a dark stripe');
        }
        const settling = [];
        for (const hz of [30,60,120]) settling.push(await call('settling',hz));
        console.log('Settling',settling);
        for (const {hz,spike,step,travel,maxStep,backward,dry,reset} of settling) {
          assert(step>8 && step<10,'The reflected stripe follows a sustained 6.25 px level change');
          assert(spike<step*.22 && (hz<60 || spike<1),'A single bad sample cannot jerk the image');
          assert(maxStep<step*.22 && backward<.09,'The stripe glides to rest without snapping or ringing');
          assert(travel>step*.18 && travel<step*.64,'The reflection is already responding after 100 ms');
          assert.equal(dry,0,'The exposed air clears in the first frame of the dip');
          assert(reset<.1,'A new world starts without a residual wave');
        }
        const travel = settling.map(frame=>frame.travel);
        assert(Math.max(...travel)-Math.min(...travel)<.7,'Response time is consistent at 30, 60 and 120 Hz');
        const stream = await call('stream');
        console.log('Creek breakup', stream);
        for (const sample of stream) {
          assert(sample.minAlpha > 100, 'A moving stream stays connected as pressure falls');
          assert(sample.maxBlue < 40, 'Water keeps its teal highlights instead of switching to blue dots');
          assert.equal(sample.gap, 0, 'A detached drop cannot fill the air behind it');
          assert(sample.drop > 100, 'The last drop remains visible');
        }
        const plume = await call('stream', true);
        console.log('Air hose in brine', plume);
        for (const sample of plume) {
          assert(sample.minAlpha > 50, 'Cross-flow brine spray has no dry stripes');
          assert.equal(sample.gap, 0, 'Separated brine stays separated');
          assert(sample.drop > 65, 'Single brine drops remain visible');
        }
        const shelf = await call('shelfReflection');
        console.log('Reflection below shelf', shelf);
        assert(shelf.saltAlpha > 125 && shelf.saltBlue > 75 && shelf.saltGreen > 64,
          'In a dark tunnel, brine keeps visible transmitted colour');
        assert(shelf.blocked < 4 && shelf.open > 45, 'The shelf blocks the upstairs light while the open pool reflects it');
        assert(shelf.jump < 12, 'The reflected roof fades without a vertical tile seam');
      }
      console.log('Scene', await call('scene'));
      const sealed = await call('discovery', 'sealed');
      assert.equal(sealed.discovered, false, 'The fixture starts undiscovered behind a single wall');
      await call('draw');
      const hidden = await call('pixels');
      console.log(cpu ? 'CPU hidden pocket' : 'GPU hidden pocket', { painted: hidden.painted, revision: hidden.revision });
      assert.equal(hidden.painted, 0, 'Undiscovered water is completely invisible, including curved edges');
      await call('discovery', 'disable');
      const debugVisible = await call('pixels');
      assert(debugVisible.wet > 1000, 'Disabling fog reveals water for debugging');
      await call('discovery', 'enable');
      const hiddenAgain = await call('pixels');
      assert.equal(hiddenAgain.painted, 0, 'Re-enabling fog hides the same pocket without changing terrain');
      assert(hiddenAgain.revision > debugVisible.revision, 'Lighting changes invalidate the liquid mask');
      if (!cpu) {
        await call('mode', 'legacy');
        assert.equal((await call('pixels')).painted, 0, 'Legacy GPU particles cannot expose undiscovered water');
        await call('mode', 'surface');
      }
      const breached = await call('discovery', 'breach');
      assert.equal(breached.discovered, true, 'Digging through the wall discovers the basin');
      assert.equal(breached.count, sealed.count, 'Discovery preserves the water supply');
      const revealed = await call('pixels');
      assert(revealed.wet > 1000, 'Water appears immediately when the pocket is opened');
      assert(revealed.revision > hiddenAgain.revision, 'Digging refreshes the visible water contour');
      await call('discovery', 'reload');
      assert((await call('pixels')).wet > 1000, 'Rebuilding lighting after a load keeps connected water visible');
      // Resume the existing geometry checks with their original fixture.
      await call('discovery', 'disable');
      await call('scene');
      await call('draw');
      const pixels = await call('pixels'); console.log(cpu ? 'CPU' : 'GPU', pixels);
      if (process.env.DUMP) {
        const dump = path.resolve(process.env.DUMP);
        assert(dump !== root && !dump.startsWith(root + path.sep)); fs.mkdirSync(dump, { recursive: true });
        await call('draw'); await page.screenshot({ path: path.join(dump, cpu ? 'water-cpu.png' : 'water-gpu.png') });
      }
      assert(pixels.wet > 1000, 'The basin still renders water');
      assert(pixels.blocked > 20, 'Fixture covers curved lips inside empty collision tiles');
      assert(pixels.leaking < pixels.blocked * 0.02, 'Water cannot paint square corners over the visible cave lip');
      if (!cpu) assert(pixels.wetCutaway > pixels.cutaway * 0.8, 'Water reaches rounded cutaways beyond collision tiles');
      if (pixels.dry >= 0) assert.equal(pixels.dry, 0, 'A sealed empty pocket stays dry');
      const cache = await call('cache'); console.log('Cache', cache);
      assert.equal(cache.pan, cache.first, 'Sub-tile camera movement reuses the bitmap');
      assert(cache.dig > cache.pan && cache.restore > cache.dig, 'Digging and restored terrain refresh the boundary immediately');
      if (!cpu) {
        await call('mode', 'legacy');
        const legacy = await call('pixels');
        assert(legacy.wet > 1000 && legacy.leaking === 0, 'Legacy GPU discs also respect the visible wall');
        await call('mode', 'square');
        const square = await call('pixels');
        assert(square.leaking > 20, 'The same fixture reproduces the old square-tile artifact');
        if (process.env.DUMP) {
          await call('draw'); await page.screenshot({ path: path.join(process.env.DUMP, 'water-before.png') });
        }
        await call('mode', 'surface');
        await call('scene', false, true); await call('draw');
        const contact = await call('pixels'); console.log('Separated contact row', contact);
        if (process.env.DUMP) {
          await call('draw'); await page.screenshot({ path: path.join(process.env.DUMP, 'water-contact.png') });
        }
        if (!process.env.CONTACT_BASELINE) assert.equal(contact.bankGaps, 0, 'A full basin reaches its submerged walls and floor');
        await call('scene', false, { gap: 2.2, topGap: 4.4 });
        const ceiling = await call('pixels'); console.log('Receding ceiling', ceiling);
        if (process.env.DUMP) {
          await call('draw'); await page.screenshot({ path: path.join(process.env.DUMP, 'water-ceiling.png') });
        }
        if (!process.env.CONTACT_BASELINE) assert(ceiling.ceilingFilm < ceiling.ceilingProbes * 0.5, 'Water can detach from the ceiling without an adhesive film');
        await call('scene', false, { gap: 2.2, topGap: 18 });
        const air = await call('pixels');
        assert.equal(air.ceilingAir, 0, 'Contact wetting leaves a real air gap below the ceiling empty');
        await call('scene', false, { cross: true, gap: 2.2, zoom: 2.4 });
        const cross = await call('pixels'); console.log('Cross pocket', cross);
        if (!process.env.CONTACT_BASELINE) assert.equal(cross.bankGaps, 0, 'The narrow cross-shaped pocket has continuous submerged wall contact');
        await call('settle');
        const settled = await call('pixels'); console.log('Settled cross pocket', settled);
        if (!process.env.CONTACT_BASELINE) assert.equal(settled.bankGaps, 0, 'Real settling keeps submerged walls and the floor in contact');
        if (process.env.DUMP) {
          await call('draw'); await page.screenshot({ path: path.join(process.env.DUMP, 'water-cross.png') });
        }
      }
      await page.setViewportSize({ width: 700, height: 600 });
      await call('scene', true); await call('discovery', 'reload');
      await call('discovery', 'enable'); await call('draw');
      const surface = await call('pixels');
      assert(surface.wet > 1000 && surface.leaking === 0, 'Resized surface pond retains its curved boundary');
      const ledges = await call('ledges');
      console.log('Ledge landings', ledges);
      assert.equal(ledges.count, cpu ? 3 : 6);
      ledges.rows.forEach((y,i) => {
        const floor = i % 3 === 1 ? 0 : 2;
        assert(y > floor - .08 && y < floor, 'Particle ' + i + ' rests on the correct floor');
      });
      const wet = await call('wetSoil');
      console.log('Wet soil', wet);
      assert(wet.ledge > 75 && wet.ore > 75 && wet.seam > 55, 'Wet soil joins across ore');
      assert(wet.corner < 8 && !wet.hole && !wet.rock, 'The stain respects curved air and stone boundaries');
      assert(wet.edgeJump < 22, 'No square edge where the wet vein meets dry dirt');
      assert.equal(wet.dug, 0, 'Mined dirt leaves no stain');
      assert.deepEqual(errors, [], 'No browser or GPU validation errors');
      await page.close();
    }
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
  console.log('Water discovery, contour, corner contact, dry pocket, cache and renderer checks passed.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
