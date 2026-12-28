// The little sluice on the loading screen. All dimensions, including the
// collision field, are in artwork pixels. This runs before the mine exists.
(function () {
  'use strict';
  function createScene(canvas, type) {
    var ctx = canvas.getContext('2d');
    var time = 0, nextDrop = .16, remainder = 0, particles = [];
    var width = canvas.width, surface = 96, top = 62;
    type.width = width; type.height = canvas.height;
    var pen = type.getContext('2d');
    var rock = new Uint8Array(width * (surface + 2));
    var seed = 27;
    function random() {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    }

    // Hand-cut the six letters just once. Each stroke is solid to the ore.
    function cut(x, y, w, h) {
      for (var row = top + y; row < top + y + h; row++) rock.fill(1, row * width + x, row * width + x + w);
    }
    cut(65,0,19,8); cut(63,2,23,7); cut(61,4,9,13); cut(78,4,9,6);
    cut(63,15,22,5); cut(65,13,18,8); cut(78,17,9,14);
    cut(61,24,9,7); cut(63,27,22,6); cut(65,28,18,8);
    cut(92,0,9,36); cut(100,27,14,9);
    // Leave a notch on the right lip of the U.
    cut(119,0,9,30); cut(144,3,9,27); cut(121,26,30,7); cut(124,29,24,7);
    cut(158,0,9,36);
    cut(176,0,18,8); cut(174,2,22,5); cut(172,4,9,28); cut(189,4,9,8);
    cut(189,23,9,9); cut(174,28,22,6); cut(176,27,18,9);
    cut(203,0,9,36); cut(211,0,16,8); cut(211,13,13,8); cut(211,27,16,9);
    for (var i = top * width; i < rock.length; i++) {
      if (!rock[i]) continue;
      var x = i % width, y = Math.floor(i / width);
      var tint = !rock[i-width] ? '#fff7e3' : !rock[i+width*2] ? '#9c8164' :
        !rock[i+width*3] ? '#d3b995' : '#f1e4c8';
      if (y >= surface - 3) tint = y < surface - 1 ? '#b2bfac' : '#577c7d';
      pen.fillStyle = tint;
      pen.fillRect(x, y, 1, 1);
    }

    // Two damped spring chains, one across the U and one across the creek.
    // Neighbouring columns exchange momentum when a drop enters or leaves.
    function channel(start, end, level) {
      return { start: start, end: end, y: level, h: new Float32Array(end - start), v: new Float32Array(end - start) };
    }
    var bowl = channel(128, 144, top + 5), creek = channel(0, width, surface);
    function disturb(w, x, speed) {
      var at = Math.floor(x) - w.start;
      for (var j = -2; j <= 2; j++) {
        var k = at + j;
        if (k >= 0 && k < w.h.length) w.v[k] += speed * (1 - Math.abs(j) / 3);
      }
    }
    function wave(w, dt) {
      var h = w.h, v = w.v, n = h.length;
      for (var j = 0; j < n; j++) {
        var slope = (j ? h[j-1] : h[j]) + (j+1 < n ? h[j+1] : h[j]) - 2 * h[j];
        v[j] += (slope * 3600 - h[j] * 90 - v[j] * 4) * dt;
      }
      for (j = 0; j < n; j++) h[j] = Math.max(-4, Math.min(4, h[j] + v[j] * dt));
    }
    function drop(x, y, vx, vy, radius, gold) {
      if (particles.length < 48) particles.push({ x:x, y:y, vx:vx, vy:vy, r:radius, gold:gold, age:0, wet:false });
    }
    function splash(w, x, force) {
      disturb(w, x, force);
      var count = Math.min(7, Math.floor(force / 12));
      for (var j = 0; j < count; j++) {
        drop(x, w.y - 3, random()*60-30, -18-random()*force*.65, .45 + random()*.55, false);
      }
    }
    // Resolve a circular stone against the nearest points on solid pixels.
    // A small amount of restitution leaves the chips rattling down the steps.
    function collide(p) {
      for (var y = Math.max(top, Math.floor(p.y-p.r)); y <= Math.floor(p.y+p.r); y++) {
        for (var x = Math.floor(p.x-p.r); x <= Math.floor(p.x+p.r); x++) {
          if (!rock[y*width+x]) continue;
          var dx = p.x - Math.max(x, Math.min(x+1, p.x));
          var dy = p.y - Math.max(y, Math.min(y+1, p.y));
          var d = Math.hypot(dx, dy);
          if (!d || d >= p.r) continue;
          dx /= d; dy /= d;
          p.x += dx*(p.r-d); p.y += dy*(p.r-d);
          var vn = p.vx*dx + p.vy*dy;
          if (vn >= 0) continue;
          p.vx -= 1.48*vn*dx; p.vy -= 1.48*vn*dy;
          if (dy < -.5) p.vx *= .94;
        }
      }
    }
    function step(dt) {
      time += dt;
      wave(bowl, dt); wave(creek, dt);
      if (time >= nextDrop) {
        var gold = random() < .24;
        drop(133 + 7*random(), 0, random()*10-5, 39, gold ? 2.1 : 1.65, gold);
        nextDrop = time + .26 + random()*.45;
      }
      for (var j = particles.length-1; j >= 0; j--) {
        var p = particles[j];
        p.age += dt;
        p.vy += (p.wet ? 47 : 226) * dt;
        p.x += p.vx * dt; p.y += p.vy * dt;
        var w = p.x >= bowl.start && p.x < bowl.end ? bowl : creek;
        var remove = p.age > 4 || p.x < 2 || p.x >= width-2 || p.y >= canvas.height;
        if (p.y+p.r >= top) {
          if (!p.wet && p.vy > 0 && p.y >= w.y + w.h[Math.floor(p.x)-w.start]) {
            var impact = p.r < 1 ? 6 : Math.min(82, p.vy * p.r * .26);
            splash(w, p.x, impact);
            if (w === bowl && impact > 24) {
              // A displaced bead clears the low lip and falls into the creek.
              drop(143, top+1, 39 + random()*11, -36, 1.25, false);
            }
            if (p.gold && w === bowl) {
              p.wet = true; p.vy *= .16; p.vx *= .3;
            } else remove = true;
          }
          if (!remove && (p.gold || p.r >= 1)) collide(p);
          if (!p.gold && p.age > 1.5) remove = true;
        }
        if (remove) particles.splice(j, 1);
      }
      // Pairwise contacts only for the handful of solid bits of ore.
      for (j = 0; j < particles.length; j++) {
        var a = particles[j];
        if (!a.gold) continue;
        for (var k = 0; k < j; k++) {
          var b = particles[k];
          if (!b.gold) continue;
          var dx = a.x-b.x, dy = a.y-b.y, d = Math.hypot(dx, dy);
          if (!d || d >= a.r+b.r) continue;
          dx /= d; dy /= d;
          var push = (a.r+b.r-d)*.5, impulse = Math.max(0, (b.vx-a.vx)*dx + (b.vy-a.vy)*dy)*.65;
          a.x += dx*push; a.y += dy*push; b.x -= dx*push; b.y -= dy*push;
          a.vx += dx*impulse; a.vy += dy*impulse; b.vx -= dx*impulse; b.vy -= dy*impulse;
        }
      }
    }

    function rect(x, y, w, h, colour) {
      ctx.fillStyle = colour;
      ctx.fillRect(Math.round(x), Math.round(y), w, h);
    }
    function draw() {
      ctx.clearRect(0, 0, width, canvas.height);
      ctx.drawImage(type, 0, 0);
      var j, x, y;
      for (j = 0; j < bowl.h.length; j++) {
        x = j + bowl.start; y = Math.round(bowl.y + bowl.h[j]);
        rect(x,y,1,top+26-y,'#166076');
        rect(x,y,1,6,'#258fa0');
        rect(x,y,1,2,'#56ccce');
        rect(x,y,1,1,'#b9f6e3');
      }
      // Reflect the stone faces a scanline at a time. The moving surface
      // breaks the reflection and carries the impulse out past the word.
      for (j = 0; j < 15; j++) {
        var offset = Math.round(Math.sin(time*2.3+j*1.7)*j*.42 + creek.h[155+j]*2);
        ctx.globalAlpha = .31 * (1 - j/15);
        ctx.drawImage(type, 0, surface-2-j*2, width, 1, offset, surface+j, width, 1);
      }
      ctx.globalAlpha = 1;
      for (x = 16; x < width-16; x++) {
        var h = creek.h[x];
        var crest = Math.sin(x*.28-time*2) + Math.sin(x*.12+time*1.6) + Math.sin(x*.57-time);
        var edge = Math.min(1, (x-16)/38, (width-16-x)/38);
        y = Math.round(surface + h + .24*crest);
        ctx.globalAlpha = edge;
        rect(x,y,1,1,Math.abs(h) > .48 || crest > 1.9 ? '#98ded9' : crest > .5 ? '#448792' : '#1d4752');
        if (crest > 1.3) rect(x,y+2,1,1,'#2e6471');
        if (crest < -1.85) rect(x,y+6,1,1,'#24404a');
      }
      for (j = 0; j < particles.length; j++) {
        var p = particles[j];
        x = p.x; y = p.y;
        ctx.globalAlpha = Math.min(1, y/25, (4-p.age)*2.5);
        if (p.gold) {
          rect(x-2,y-1,4,3,'#b66728');
          rect(x-1,y-2,3,3,'#f6aa36');
          rect(x-1,y-2,2,1,'#fff1a0');
          rect(x-2,y-1,1,1,'#ffd271');
        } else if (p.r >= 1) {
          var tail = Math.max(1, Math.round(Math.abs(p.vy)*.036));
          rect(x,y-tail,1,tail,'#40869d');
          rect(x-1,y-1,3,2,'#61c8d5');
          rect(x-1,y-1,1,1,'#e4fff4');
          rect(x,y+1,1,1,'#3795b0');
        } else rect(x,y,1,1,p.vy < 0 ? '#dafbef' : '#6ec5cd');
      }
      ctx.globalAlpha = 1;
    }

    function advance(elapsed) {
      remainder += Math.max(0, Math.min(.06, elapsed / 1000));
      while (remainder >= 1/120) { step(1/120); remainder -= 1/120; }
      draw();
    }
    function tap(x, y) {
      if (y >= surface-2) splash(creek, x, 86);
      else if (x >= bowl.start && x < bowl.end && y >= bowl.y) {
        splash(bowl, x, 76);
        // Kick up the settled grains when a finger dips into the trough.
        particles.forEach(function (p) {
          if (!p.wet) return;
          p.vy = -28-random()*13;
          p.vx = (p.x-x)*2;
        });
      } else {
        drop(x, Math.min(top-8, y), random()*44-22, 42, 2.1, true);
      }
    }

    drop(132, 85, 0, 0, 2.1, true);
    drop(137, 84, 0, 0, 2.1, true);
    particles[0].wet = particles[1].wet = true;
    drop(134, 49, 4, 98, 1.6, false);
    drop(139, 27, -2, 85, 1.0, false);
    drop(155, 79, 1, 64, 1.25, false);
    disturb(creek, 155, 40);
    draw();
    return { advance: advance, tap: tap };
  }

  // Keep the scene moving during long stretches of synchronous mine setup.
  // The first frame and the fallback are local. Only swap in the worker's
  // canvas after it has drawn, so a blocked or stalled worker is harmless.
  function renderOffscreen() {
    var scene, frame, last;
    function paint(now) {
      scene.advance(now - last);
      last = now;
      frame = requestAnimationFrame(paint);
    }
    self.onmessage = function (e) {
      var m = e.data;
      if (m.canvas) {
        scene = createScene(m.canvas, new OffscreenCanvas(1, 1));
        self.postMessage('painted');
      }
      if (m.x != null) { scene.tap(m.x, m.y); return; }
      if (frame) cancelAnimationFrame(frame);
      last = performance.now();
      frame = m.active ? requestAnimationFrame(paint) : 0;
    };
  }

  var canvas = document.getElementById('gm-loading-water');
  if (!canvas || !canvas.getContext('2d')) return;
  var title = canvas.parentNode, root = document.getElementById('game-intro');
  var letters = document.createElement('canvas');
  letters.setAttribute('aria-hidden', 'true');
  var motion = matchMedia('(prefers-reduced-motion: reduce)');
  var clock = DemoActivity.create(title, { requireFocus: !window.sluiceTouchScreen });
  // Retain a still of the same waterline and lettering on the portrait
  // cover, without running the particle loop while the mine is paused.
  var mark = document.querySelector('#gm-rotate-screen canvas');
  if (window.sluiceTouchScreen && mark && mark.getContext('2d')) {
    createScene(mark, document.createElement('canvas'));
    mark.parentNode.classList.add('is-running');
  }
  var scene, last, frame, worker;

  function paint(now) {
    scene.advance(now - last);
    last = now;
    frame = clock.requestFrame(paint);
  }
  function stop() {
    if (worker) worker.terminate();
    if (frame) clock.cancelFrame(frame);
    worker = frame = scene = null;
  }
  function startLocal() {
    stop();
    scene = createScene(canvas, letters);
    if (!canvas.parentNode) title.querySelector('#gm-loading-water').replaceWith(canvas);
    title.classList.add('is-running');
    if (!motion.matches) {
      last = clock.now();
      frame = clock.requestFrame(paint);
    }
  }
  function sync() {
    if (root.dataset.state !== 'loading') { stop(); return; }
    startLocal();
    if (motion.matches || !canvas.transferControlToOffscreen || !window.Worker) return;
    var url;
    try {
      var layer = canvas.cloneNode(false), surface = layer.transferControlToOffscreen();
      var source = createScene.toString() + '\n(' + renderOffscreen.toString() + ')();';
      url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
      var task = worker = new Worker(url);
      task.onmessage = function () {
        if (worker !== task) return;
        clock.cancelFrame(frame);
        scene = frame = null;
        // A worker draw can precede its first composited frame. Keep the
        // exact static glyphs underneath, without freezing any drops or waves.
        if (!letters.parentNode) canvas.before(letters);
        canvas.replaceWith(layer);
      };
      task.onerror = function (e) {
        e.preventDefault();
        if (worker === task) startLocal();
      };
      task.postMessage({canvas:surface, active:clock.active()}, [surface]);
    } catch (err) {
      if (worker) worker.terminate();
      worker = null;
    } finally {
      if (url) URL.revokeObjectURL(url);
    }
  }
  title.addEventListener('pointerdown', function (event) {
    if (motion.matches || root.dataset.state !== 'loading' || event.button !== 0 || !event.isPrimary) return;
    var bounds = title.getBoundingClientRect();
    var x = (event.clientX-bounds.left)*canvas.width/bounds.width;
    var y = (event.clientY-bounds.top)*canvas.height/bounds.height;
    if (scene) scene.tap(x, y);
    if (worker) worker.postMessage({ x:x, y:y });
  });
  clock.onChange(function (active) {
    if (worker) worker.postMessage({active:active});
  });
  new MutationObserver(sync).observe(root, { attributes:true, attributeFilter:['data-state'] });
  motion.addEventListener('change', sync);
  sync();
})();
