  // ===== Sky and mountains on the water's GPU device (v29.11.0) =====
  // Chrome runs WebGL, WebGPU and Canvas commands on one GPU thread. On macOS,
  // leaving a WebGL context waits until its queued work has been scheduled, so
  // each frame the sky or mountains drew through WebGL could stall behind the
  // water and smoke. Here the same raymarch (150) and the same triangles (162)
  // run on the water's WebGPU device, which never needs that wait.
  //
  // The WebGL versions stay for browsers without WebGPU, for phones, and as
  // the fallback if this device fails. `?gpusky=0` selects them for testing.
  var USE_WEBGPU_BACKDROP = !/[?&]gpusky=0(?:&|$)/i.test(location.search);
  var backdropGPU = null;

  // WGSL copy of SKY_GL_FS. gl_FragCoord counts rows from the bottom, so `fc`
  // flips the row. Keep the two shaders' math and constants in step.
  var SKY_WGSL = [
    'struct Sky {',
    '  res : vec2f, sunNDC : vec2f,',
    '  sunDir : vec3f, sunOnScreen : f32,',
    '  fovY : f32, pitch : f32, aspect : f32, sunIntensity : f32,',
    '  discSize : f32, mieG : f32, moonVis : f32, moonGlow : f32,',
    '  moonNDC : vec2f, moonDiscPx : f32, moonGlowStr : f32,',
    '  moonColor : vec3f, moonGlowSize : f32,',
    '  drama : f32, sat : f32, ozone : f32, multi : f32,',
    '  gain : f32, floorLum : f32, contrast : f32, radial : f32,',
    '  twi : f32, twiShape : f32, pad0 : f32, pad1 : f32,',
    '  g : array<vec4f, 5>,',
    '}',
    '@group(0) @binding(0) var<uniform> S : Sky;',
    'const PI : f32 = 3.14159265;',
    'const PLANET : f32 = ' + SKY_PLANET_RADIUS.toFixed(1) + ';',
    'const OBSERVER : f32 = ' + SKY_OBSERVER_ALTITUDE.toFixed(1) + ';',
    'const ATMOS : f32 = 80.0;',
    'const RAYLEIGH = vec3f(0.0058, 0.0135, 0.0331);',
    'const MIE : f32 = 0.021;',
    'const OZONE = vec3f(0.00065, 0.00188, 0.000085);',
    '@vertex fn vs(@builtin(vertex_index) i : u32) -> @builtin(position) vec4f {',
    '  return vec4f(f32(i & 1u) * 4.0 - 1.0, f32(i >> 1u) * 4.0 - 1.0, 0.0, 1.0);',
    '}',
    'fn soft(a : f32, b : f32, x : f32) -> f32 {',
    '  let t = clamp((x - a) / (b - a), 0.0, 1.0);',
    '  return t * t * (3.0 - 2.0 * t);',
    '}',
    'fn rayleighDensity(h : f32) -> f32 { return exp(-max(h, 0.0) / 8.0); }',
    'fn mieDensity(h : f32) -> f32 {',
    '  let a = max(h, 0.0);',
    '  return exp(a / -1.2) + 0.07 * exp(a / -8.0);',
    '}',
    'fn ozoneDensity(h : f32) -> f32 {',
    '  return max(0.0, 1.0 - abs(clamp(h / ATMOS, 0.0, 1.0) - 0.33) / 0.35);',
    '}',
    'fn lightMarch(start : f32, mu : f32) -> vec3f {',
    '  let stepSize = max((ATMOS - start) / max(mu + 0.15, 0.04), 0.0) / 4.0;',
    '  var od = vec3f(0.0);',
    '  for (var i = 0; i < 4; i++) {',
    '    let h = start + (f32(i) + 0.5) * stepSize * mu;',
    '    if (h < 0.0 || h > ATMOS) { continue; }',
    '    od += vec3f(rayleighDensity(h), mieDensity(h), ozoneDensity(h)) * stepSize;',
    '  }',
    '  return od;',
    '}',
    'fn aces(x : vec3f) -> vec3f {',
    '  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));',
    '}',
    'fn ramp(q : f32) -> vec3f {',
    '  let p = clamp(q, 0.0, 1.0) * 4.0;',
    '  if (p < 1.0) { return mix(S.g[0].rgb, S.g[1].rgb, soft(0.0, 1.0, p)); }',
    '  if (p < 2.0) { return mix(S.g[1].rgb, S.g[2].rgb, soft(0.0, 1.0, p - 1.0)); }',
    '  if (p < 3.0) { return mix(S.g[2].rgb, S.g[3].rgb, soft(0.0, 1.0, p - 2.0)); }',
    '  return mix(S.g[3].rgb, S.g[4].rgb, soft(0.0, 1.0, p - 3.0));',
    '}',
    '@fragment fn fs(@builtin(position) at : vec4f) -> @location(0) vec4f {',
    '  let fc = vec2f(at.x, S.res.y - at.y);',
    '  let ndc = (fc / S.res) * 2.0 - 1.0;',
    '  let t = tan(S.fovY * 0.5);',
    '  let view = vec3f(ndc.x * t * S.aspect, ndc.y * t, 1.0);',
    '  let c = cos(S.pitch); let s = sin(S.pitch);',
    '  let ray = normalize(vec3f(view.x, c * view.y + s * view.z, -s * view.y + c * view.z));',
    '  let sun = normalize(S.sunDir);',
    '  let elevation = sun.y;',
    '  let skyLight = S.sunIntensity * soft(-0.16, 0.06, elevation);',
    '  let directLight = S.sunIntensity * soft(-0.08, 0.03, elevation);',
    '  let Ro = PLANET + OBSERVER;',
    '  let Ra = PLANET + ATMOS;',
    '  let bq = Ro * ray.y;',
    '  var rayEnd = -bq + sqrt(max(bq * bq - Ro * Ro + Ra * Ra, 0.0));',
    '  if (ray.y < 0.0) {',
    '    let disc = bq * bq - Ro * Ro + PLANET * PLANET;',
    '    if (disc > 0.0) {',
    '      let ground = -bq - sqrt(disc);',
    '      if (ground > 0.0) { rayEnd = min(rayEnd, ground); }',
    '    }',
    '  }',
    '  let stepSize = rayEnd / 24.0;',
    '  var viewOD = vec3f(0.0);',
    '  var sumR = vec3f(0.0);',
    '  var sumM = vec3f(0.0);',
    '  let mu = dot(ray, sun);',
    '  let gg = S.mieG * S.mieG;',
    '  let phaseR = 3.0 / (16.0 * PI) * (1.0 + mu * mu);',
    '  let phaseM = 3.0 * (1.0 - gg) * (1.0 + mu * mu) /',
    '    ((8.0 * PI) * (2.0 + gg) * pow(max(1.0 + gg - 2.0 * S.mieG * mu, 1e-4), 1.5));',
    '  for (var i = 0; i < 24; i++) {',
    '    let tt = (f32(i) + 0.5) * stepSize;',
    '    let h = sqrt(Ro * Ro + 2.0 * bq * tt + tt * tt) - PLANET;',
    '    if (h < 0.0 || h > ATMOS) { break; }',
    '    let fade = soft(0.0, 2.0, h);',
    '    let d = vec3f(rayleighDensity(h), mieDensity(h), ozoneDensity(h)) * fade;',
    '    viewOD += d * stepSize;',
    // No sunlight reaches this branch at night; the view depth above still
    // dims the moon.
    '    if (skyLight > 0.0) {',
    '      let sunOD = lightMarch(h, sun.y);',
    '      let tau = RAYLEIGH * (sunOD.x + viewOD.x) + MIE * (sunOD.y + viewOD.y) +',
    '        OZONE * S.ozone * (sunOD.z + viewOD.z);',
    '      let floorElevation = mix(0.0, -0.16, clamp(h / ATMOS, 0.0, 1.0));',
    '      let lit = soft(floorElevation - 0.02, floorElevation + 0.02, elevation);',
    '      let through = exp(-tau) * lit * stepSize;',
    '      sumR += d.x * through;',
    '      sumM += d.y * through;',
    '    }',
    '  }',
    '  var scattered = skyLight * (phaseR * RAYLEIGH * sumR + phaseM * MIE * sumM);',
    '  scattered += S.multi * skyLight * (RAYLEIGH * sumR + MIE * sumM) * (1.0 / (4.0 * PI)) * 9.0;',
    '  let viewT = exp(-(RAYLEIGH * viewOD.x + MIE * viewOD.y + OZONE * S.ozone * viewOD.z));',
    '  let sunUp = soft(-0.04, 0.04, sun.y);',
    '  let radius = 0.005 * max(S.discSize, 0.1);',
    '  let distRad = length((ndc - S.sunNDC) * S.res * 0.5) / max(S.res.y / max(S.fovY, 1e-4), 1e-4);',
    '  let q = distRad / max(radius * 0.7, 1e-5);',
    '  let shape = (exp(-q * q) * soft(radius * 1.3, radius * 0.2, distRad) +',
    '    0.25 * exp(-distRad / max(radius * 18.0, 1e-5))) * S.sunOnScreen;',
    '  var color = scattered + vec3f(1.0, 0.97, 0.92) * directLight * 12.0 * shape * viewT * sunUp;',
    '  let halo = exp(-length((ndc - S.moonNDC) * S.res * 0.5) / max(S.moonDiscPx * S.moonGlowSize, 1.0));',
    '  color += S.moonColor * halo * S.moonVis * S.moonGlow * S.moonGlowStr * viewT;',
    '  let base = pow(aces(color), vec3f(1.0 / 2.2));',
    '  let twilight = pow(1.0 - soft(0.0, S.twi, abs(elevation)), max(S.twiShape, 0.25));',
    '  let drama = clamp(S.drama, 0.0, 2.0) * twilight;',
    '  var outc = base;',
    '  if (drama > 0.001) {',
    '    let ang = acos(clamp(mu, -1.0, 1.0)) / PI;',
    '    let vert = soft(0.0, 1.0, clamp(ray.y * 1.20 + 0.06, 0.0, 1.0));',
    '    let lum = max(scattered.r, max(scattered.g, scattered.b));',
    '    var grade = ramp(mix(vert, ang, S.radial)) * pow(lum * S.gain + S.floorLum, S.contrast);',
    '    grade += S.g[0].rgb * (shape * directLight * 5.0) * viewT * sunUp;',
    '    outc = mix(base, pow(grade / (1.0 + grade), vec3f(1.0 / 2.2)), drama);',
    '    let grey = dot(outc, vec3f(0.2126, 0.7152, 0.0722));',
    '    outc = clamp(mix(vec3f(grey), outc, mix(1.0, S.sat, drama)), vec3f(0.0), vec3f(1.0));',
    '    let noise = fract(52.9829189 * fract(dot(fc, vec2f(0.06711056, 0.00583715))));',
    '    outc += (noise - 0.5) * (1.5 / 255.0) * drama;',
    '  }',
    '  return vec4f(outc, 1.0);',
    '}'
  ].join('\n');

  // One instance record per draw: shift.xy, scale, target size.xy, color.rgb.
  var MTN_WGSL = [
    'struct Out { @builtin(position) at : vec4f, @location(0) @interpolate(flat) color : vec3f }',
    '@vertex fn vs(@location(0) pos : vec2f, @location(1) place : vec4f, @location(2) tone : vec4f) -> Out {',
    '  let p = pos * place.z + place.xy;',
    '  return Out(vec4f(p.x / place.w * 2.0 - 1.0, 1.0 - p.y / tone.x * 2.0, 0.0, 1.0), tone.yzw);',
    '}',
    '@fragment fn fs(@location(0) @interpolate(flat) color : vec3f) -> @location(0) vec4f { return vec4f(color, 1.0); }'
  ].join('\n');
  var MTN_BATCHES = ['body', 'snow', 'rim', 'left', 'right', 'snowLeft', 'snowRight'];
  var MTN_DRAW_FLOATS = 8;

  function backdropGPUCreate(water) {
    // Phones keep WebGL here unless ?gpusky=1 asks for the shared device.
    var phone = isMobile && !/[?&]gpusky=1(?:&|$)/i.test(location.search);
    if (!USE_WEBGPU_BACKDROP || phone || !water || !navigator.gpu || !window.GPUTextureUsage) return null;
    var hub = { device: null, format: navigator.gpu.getPreferredCanvasFormat(), ready: false, failed: false,
      sky: null, mtn: null, readyPromise: null };
    hub.readyPromise = Promise.resolve(water.readyPromise).then(function () {
      var device = water.device;
      if (!device || water.failed) { hub.failed = true; return false; }
      hub.device = device;
      device.lost.then(function () { hub.failed = true; hub.ready = false; });
      var skyModule = device.createShaderModule({ label: 'sluice-sky', code: SKY_WGSL });
      var mtnModule = device.createShaderModule({ label: 'sluice-mountains', code: MTN_WGSL });
      return Promise.all([
        device.createRenderPipelineAsync({ label: 'sluice-sky', layout: 'auto',
          vertex: { module: skyModule, entryPoint: 'vs' },
          fragment: { module: skyModule, entryPoint: 'fs', targets: [{ format: hub.format }] },
          primitive: { topology: 'triangle-list' } }),
        device.createRenderPipelineAsync({ label: 'sluice-mountains', layout: 'auto',
          vertex: { module: mtnModule, entryPoint: 'vs', buffers: [
            { arrayStride: 8, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x2' }] },
            { arrayStride: MTN_DRAW_FLOATS * 4, stepMode: 'instance', attributes: [
              { shaderLocation: 1, offset: 0, format: 'float32x4' }, { shaderLocation: 2, offset: 16, format: 'float32x4' }] }] },
          fragment: { module: mtnModule, entryPoint: 'fs', targets: [{ format: hub.format }] },
          primitive: { topology: 'triangle-list' }, multisample: { count: 4 } })
      ]).then(function (pipes) {
        if (hub.failed) return false;
        hub.sky = backdropSky(hub, pipes[0]);
        hub.mtn = backdropMountains(hub, pipes[1]);
        hub.ready = true;
        return true;
      });
    }).catch(function (error) {
      hub.failed = true;
      console.warn('[sluice] WebGPU backdrop unavailable, using WebGL:', error && error.message);
      return false;
    });
    return hub;
  }

  function backdropCanvas(hub, alphaMode) {
    var canvas = document.createElement('canvas');
    canvas.width = canvas.height = 2;
    var context = canvas.getContext('webgpu');
    if (!context) throw new Error('no WebGPU canvas');
    context.configure({ device: hub.device, format: hub.format, alphaMode: alphaMode });
    return { canvas: canvas, context: context };
  }
  function backdropActive() { return !!(backdropGPU && backdropGPU.ready && !backdropGPU.failed); }

  // ---- Sky ----
  function backdropSky(hub, pipe) {
    var target = backdropCanvas(hub, 'opaque');
    var uniforms = hub.device.createBuffer({ label: 'sky-uniforms', size: 224, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    function still() {
      var c = document.createElement('canvas');
      return { canvas: c, context: c.getContext('2d', { alpha: false }), key: '', rows: 0, sun: { x: 0, y: 0, vis: 0 } };
    }
    var cut = document.createElement('canvas');
    return { target: target, pipe: pipe, uniforms: uniforms, values: new Float32Array(56),
      bind: hub.device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: uniforms } }] }),
      front: still(), back: still(), cut: cut, cutContext: cut.getContext('2d'), cutFrom: null, cutKey: '', cutRows: -1 };
  }

  // Everything the raymarch depends on. The clock bucket is kept apart so a
  // normal clock step can be told from a jump. renderSkyGL also keys on the
  // zoom, but no input uses it: that repainted the sky all through a zoom.
  function backdropSkyLook(rw, rh) {
    var g = SKY_SUNSET_GRADE;
    return rw + 'x' + rh + '|' + Math.round(moonPhase * 1000) + '|' +
      (g.drama + g.twi * 3 + g.twiShape + g.sat + g.contrast + g.gain + g.radial + g.ozone + g.multi + g.floor).toFixed(2);
  }

  // Same camera, sun and moon inputs as renderSkyGL.
  function backdropSkyInputs(out, sun, cw, ch, rw, rh, skyBottomPx) {
    var fovY = SUN.fovY_deg * Math.PI / 180, pitch = SUN.pitch_deg * Math.PI / 180;
    var aspect = cw / Math.max(1, ch), arc = computeSunElevation(timeOfDay);
    var altitude = Math.sin(arc) * SUN.altitude_deg * Math.PI / 180;
    var azimuth = Math.cos(arc) * SUN.azimuth_deg * Math.PI / 180;
    var x = Math.cos(altitude) * Math.sin(azimuth), y = Math.sin(altitude), z = Math.cos(altitude) * Math.cos(azimuth);
    var cP = Math.cos(pitch), sP = Math.sin(pitch), vy = cP * y - sP * z, vz = sP * y + cP * z;
    var half = Math.tan(fovY * 0.5), front = vz > 0.0001;
    var nx = front ? x / (vz * half * aspect) : 999, ny = front ? vy / (vz * half) : 999;
    var fade = Math.max(0, Math.min(1, (y + 0.04) / 0.08));
    sun.x = (1 + nx) * 0.5 * cw; sun.y = (1 - ny) * 0.5 * ch;
    sun.vis = (front ? 1 : 0) * fade * fade * (3 - 2 * fade);
    var moon = celestialPos('moon', cw, skyBottomPx), g = SKY_SUNSET_GRADE, m = MOON_TUNE;
    out.set([rw, rh, nx, ny, x, y, z, front ? 1 : 0, fovY, pitch, aspect, SUN.intensity,
      SUN.discSize, SUN.mieG, moon.vis, (1 - Math.cos(moonPhase * Math.PI * 2)) * 0.5,
      (moon.x / cw) * 2 - 1, 1 - (moon.y / ch) * 2, m.size * SKY_GL_RES_SCALE, m.glowStrength,
      m.glowR, m.glowG, m.glowB, m.glowSize, g.drama, g.sat, g.ozone, g.multi,
      g.gain, g.floor, g.contrast, g.radial, g.twi, g.twiShape, 0, 0]);
    for (var i = 0; i < 5; i++) out.set(g.stops[i], 36 + i * 4);
  }

  // Draw rows [from, to) of a still with the uniforms currently loaded.
  function backdropSkyRows(sky, still, from, to) {
    var device = backdropGPU.device, rw = still.canvas.width;
    var encoder = device.createCommandEncoder();
    var pass = encoder.beginRenderPass({ colorAttachments: [{ view: sky.target.context.getCurrentTexture().createView(),
      loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } }] });
    pass.setPipeline(sky.pipe); pass.setBindGroup(0, sky.bind);
    pass.setScissorRect(0, from, rw, to - from); pass.draw(3); pass.end();
    device.queue.submit([encoder.finish()]);
    still.context.drawImage(sky.target.canvas, 0, from, rw, to - from, 0, from, rw, to - from);
    still.rows = to;
  }

  // The sky changes about five times a second as the clock runs. Painting a
  // whole new one in a single frame was a small, regular GPU spike, so the
  // next sky is painted a strip at a time behind the one on screen, then
  // swapped in. A jump in time, size or tuning paints everything at once.
  // Rows under the horizon are only painted once the camera can see them.
  var SKY_STRIPS = 6;
  function renderSkyWGPU(cw, ch, skyBottomPx) {
    if (!backdropActive()) return null;
    var sky = backdropGPU.sky, scale = SKY_GL_RES_SCALE;
    var rw = Math.max(2, Math.round(cw * scale)), rh = Math.max(2, Math.round(ch * scale));
    var look = backdropSkyLook(rw, rh), bucket = Math.round(timeOfDay * 2400), key = bucket + '|' + look;
    // The shader kept rows whose center is above the cut, compared as float32.
    var at = Math.fround(skyBottomPx * scale), rows = at < 0.5 ? 0 : Math.min(rh, Math.floor(at - 0.5) + 1);
    var spare = Math.min(rh, Math.max(rows, 1) + 24), front = sky.front, back = sky.back;
    if (sky.target.canvas.width !== rw || sky.target.canvas.height !== rh) {
      [sky.target.canvas, front.canvas, back.canvas, sky.cut].forEach(function (c) { c.width = rw; c.height = rh; });
      front.context.imageSmoothingEnabled = back.context.imageSmoothingEnabled = sky.cutContext.imageSmoothingEnabled = false;
      front.key = back.key = sky.cutKey = ''; sky.loaded = '';
    }
    function load(still, stillKey, stillBucket) {
      backdropSkyInputs(sky.values, still.sun, cw, ch, rw, rh, skyBottomPx);
      still.key = stillKey; still.bucket = stillBucket; still.look = look; still.rows = 0;
      still.values = still.values || new Float32Array(56); still.values.set(sky.values);
    }
    function paint(still, to) {
      if (to <= still.rows) return;
      if (sky.loaded !== still.key) { backdropGPU.device.queue.writeBuffer(sky.uniforms, 0, still.values); sky.loaded = still.key; }
      backdropSkyRows(sky, still, still.rows, to);
    }
    var step = Math.abs(bucket - front.bucket); step = Math.min(step, 2400 - step);
    if (front.key !== key && (!front.key || front.look !== look || step > 3)) { load(front, key, bucket); back.key = ''; }
    else if (front.key !== key) {
      if (!back.key || back.look !== look) load(back, key, bucket);
      paint(back, Math.min(spare, back.rows + Math.ceil(spare / SKY_STRIPS)));
      if (back.rows >= spare) { sky.front = back; sky.back = front; front.key = ''; front = back; }
    }
    if (front.rows < rows) paint(front, spare);
    skyGLSun = front.sun;
    if (rows >= rh) return front.canvas;
    // Below the horizon the sky stays transparent, as the clipped shader left it.
    if (sky.cutKey !== front.key || sky.cutRows !== rows) {
      sky.cutContext.clearRect(0, 0, rw, rh);
      if (rows > 0) sky.cutContext.drawImage(front.canvas, 0, 0, rw, rows, 0, 0, rw, rows);
      sky.cutKey = front.key; sky.cutRows = rows;
    }
    return sky.cut;
  }

  // ---- Mountains ----
  function backdropMountains(hub, pipe) {
    return { target: backdropCanvas(hub, 'premultiplied'), pipe: pipe, layers: {}, msaa: null, width: 0, height: 0,
      draws: new Float32Array(MTN_DRAW_FLOATS * 64), drawBuffer: null, lights: new Float32Array(12 * 32), lightBuffer: null };
  }

  function backdropLayer(mtn, cfg) {
    var baseY = SKY_ROWS * TILE + (cfg.baseYOffset || 0), range = mtnLayerRange(cfg), old = mtn.layers[cfg.seed];
    if (old && old.first <= range.first && old.last >= range.last && old.baseY === baseY) return old;
    var first = range.first - MTN_CACHE_MARGIN, last = range.last + MTN_CACHE_MARGIN;
    var tris = mtnLayerTriangles(cfg, baseY, first, last), data = [], batches = {};
    for (var i = 0; i < MTN_BATCHES.length; i++) {
      var name = MTN_BATCHES[i];
      batches[name] = { first: data.length / 2, count: tris[name].length / 2 };
      for (var j = 0; j < tris[name].length; j++) data.push(tris[name][j]);
    }
    var bytes = new Float32Array(data), device = backdropGPU.device;
    var buffer = device.createBuffer({ label: 'mountains', size: Math.max(8, bytes.byteLength), usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(buffer, 0, bytes);
    if (old) old.buffer.destroy();
    return mtn.layers[cfg.seed] = { first: first, last: last, baseY: baseY, buffer: buffer, batches: batches };
  }

  function drawMountainsWGPU(layers) {
    if (!backdropActive() || ctx.globalAlpha !== 1 || ctx.globalCompositeOperation !== 'source-over') return false;
    var transform = ctx.getTransform(), ws = transform.a;
    if (transform.b || transform.c || transform.d !== ws || ws <= 0) return false;
    var mtn = backdropGPU.mtn, device = backdropGPU.device, band = mtnBand(layers, ws, transform.f), i, j;
    if (band.bottom <= band.top) return true;
    var w = canvas.width, h = band.bottom - band.top, max = device.limits.maxTextureDimension2D;
    if (w > max || h > max) return false;
    if (mtn.width !== w || mtn.height < h) {
      // Grow in steps, so a camera move of one pixel never reallocates.
      mtn.target.canvas.width = mtn.width = w; mtn.target.canvas.height = mtn.height = Math.min(max, Math.ceil(h / 64) * 64);
      if (mtn.msaa) mtn.msaa.destroy();
      mtn.msaa = device.createTexture({ label: 'mountain-msaa', size: [w, mtn.height], sampleCount: 4, format: backdropGPU.format,
        // Samples live only inside the pass. Where supported, keep them in tile
        // memory instead of allocating and touching a full multisample texture.
        usage: GPUTextureUsage.RENDER_ATTACHMENT | (GPUTextureUsage.TRANSIENT_ATTACHMENT || 0) });
      mtn.msaaView = mtn.msaa.createView();
    }
    var list = [], lights = 0;
    function add(buffer, first, count, x, y, color) {
      if (!color || !count) return;
      var at = list.length * MTN_DRAW_FLOATS, d = mtn.draws, rgb = typeof color === 'string' ? color.match(/[\d.]+/g) : [color.r, color.g, color.b];
      if (at + MTN_DRAW_FLOATS > d.length) { mtn.draws = new Float32Array(d.length * 2); mtn.draws.set(d); d = mtn.draws; mtn.drawBuffer = null; }
      d[at] = x; d[at + 1] = y; d[at + 2] = ws; d[at + 3] = w; d[at + 4] = mtn.height;
      d[at + 5] = rgb[0] / 255; d[at + 6] = rgb[1] / 255; d[at + 7] = rgb[2] / 255;
      list.push({ buffer: buffer, first: first, count: count });
    }
    for (i = 0; i < layers.length; i++) {
      var cfg = layers[i], layer = backdropLayer(mtn, cfg), colors = mountainColors(cfg);
      var x = transform.e + cam.x * cfg.parallax * ws, y = transform.f - band.top;
      for (j = 0; j < MTN_BATCHES.length; j++) {
        var batch = layer.batches[MTN_BATCHES[j]];
        add(layer.buffer, batch.first, batch.count, x, y, colors[MTN_BATCHES[j] === 'body' ? 'fill' : MTN_BATCHES[j]]);
      }
      mtnEachLight(cfg, layer.baseY, function (lx, ly, rgb) {
        if ((lights + 1) * 12 > mtn.lights.length) return;
        mtn.lights.set([lx, ly, lx + 1, ly, lx, ly + 1, lx, ly + 1, lx + 1, ly, lx + 1, ly + 1], lights * 12);
        add(null, lights * 6, 6, transform.e, y, rgb); lights++;
      });
    }
    if (!mtn.drawBuffer) mtn.drawBuffer = device.createBuffer({ label: 'mountain-draws', size: mtn.draws.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    if (!mtn.lightBuffer) mtn.lightBuffer = device.createBuffer({ label: 'mountain-lights', size: mtn.lights.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(mtn.drawBuffer, 0, mtn.draws, 0, list.length * MTN_DRAW_FLOATS);
    if (lights) device.queue.writeBuffer(mtn.lightBuffer, 0, mtn.lights, 0, lights * 12);
    var encoder = device.createCommandEncoder();
    var pass = encoder.beginRenderPass({ colorAttachments: [{ view: mtn.msaaView, resolveTarget: mtn.target.context.getCurrentTexture().createView(),
      loadOp: 'clear', storeOp: 'discard', clearValue: { r: 0, g: 0, b: 0, a: 0 } }] });
    pass.setPipeline(mtn.pipe); pass.setVertexBuffer(1, mtn.drawBuffer);
    pass.setScissorRect(0, 0, w, h);
    var bound = false;
    for (i = 0; i < list.length; i++) {
      var draw = list[i], buffer = draw.buffer || mtn.lightBuffer;
      if (buffer !== bound) { pass.setVertexBuffer(0, buffer); bound = buffer; }
      pass.draw(draw.count, 1, draw.first, i);
    }
    pass.end(); device.queue.submit([encoder.finish()]);
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.imageSmoothingEnabled = false;
    ctx.drawImage(mtn.target.canvas, 0, 0, w, h, 0, band.top, w, h); ctx.restore();
    return true;
  }
