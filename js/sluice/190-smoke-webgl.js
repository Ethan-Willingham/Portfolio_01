  /* ---- SmokeFluid — WebGL fluid sim (adapted from Pavel Dobryakov, MIT 2017) ---- */
  /* Inlined from smokeFluid.js. Original: https://github.com/PavelDoGreat/WebGL-Fluid-Simulation */
  var SmokeFluid = (function () {
    function createSmokeFluid() {
    'use strict';
  
    // --- independent instance state -----------------------------------
    var canvas = null;
    var gl = null;
    var ext = null;
    var ready = false;

    // Uniform state belongs to the linked program and survives program switches.
    // Each location is unique to that program; fresh init/material programs get
    // fresh keys. No other code writes these uniforms through this context.
    var uniformValues = new WeakMap();
    function sameUniform(a, b) { return a === b && (a !== 0 || 1 / a === 1 / b); }
    function uniform1i(location, x) {
      if (location == null) return;
      var old = uniformValues.get(location);
      if (old && old.kind === 0 && old.x === x) return;
      gl.uniform1i(location, x);
      if (!old) { old = {}; uniformValues.set(location, old); }
      old.kind = 0; old.x = x;
    }
    function uniform1f(location, x) {
      if (location == null) return;
      var old = uniformValues.get(location);
      if (old && old.kind === 1 && sameUniform(old.x, x)) return;
      gl.uniform1f(location, x);
      if (!old) { old = {}; uniformValues.set(location, old); }
      old.kind = 1; old.x = x;
    }
    function uniform2f(location, x, y) {
      if (location == null) return;
      var old = uniformValues.get(location);
      if (old && old.kind === 2 && sameUniform(old.x, x) && sameUniform(old.y, y)) return;
      gl.uniform2f(location, x, y);
      if (!old) { old = {}; uniformValues.set(location, old); }
      old.kind = 2; old.x = x; old.y = y;
    }
    function uniform3f(location, x, y, z) {
      if (location == null) return;
      var old = uniformValues.get(location);
      if (old && old.kind === 3 && sameUniform(old.x, x) && sameUniform(old.y, y) && sameUniform(old.z, z)) return;
      gl.uniform3f(location, x, y, z);
      if (!old) { old = {}; uniformValues.set(location, old); }
      old.kind = 3; old.x = x; old.y = y; old.z = z;
    }

  
    var config = {
      SIM_RESOLUTION: 256,
      DYE_RESOLUTION: 1024,
      DENSITY_DISSIPATION: 1.6,
      VELOCITY_DISSIPATION: 0.4,
      PRESSURE: 0.8,
      PRESSURE_ITERATIONS: 25,
      SOLID_PROJECTION: 0, // Opt-in sealed pressure boundaries for the drum.
      CURL: 26,
      SPLAT_RADIUS: 0.22,
      SHADING: true,
      OPTICAL_DENSITY: 0,
      OPTICAL_BRIGHTNESS: 0.9,
      OPTICAL_ABSORPTION: 1,
      EDGE_SHARPNESS: 0,
      OPEN_RIGHT: false,
      LIQUID_BARRIER: false,
      // Phones (v29.11.1). Changing render target costs a phone GPU more than
      // the pixels do, so share passes: see settle() and the pressure solve.
      FEWER_PASSES: false,
      VIEW_MARGIN: 0, // Share of the canvas hidden past each edge of the screen.
    };
  
    // Runtime material controls. Temperature uses the dye texture's unused
    // alpha channel, so changing a material never replaces GPU fields.
    var physicsDefaults = { HEAT: 0, COOLING: 1, BUOYANCY: 0, WEIGHT: 0, VISCOSITY: 0, EDGE_SPIN: 0 };
    var physicsLimits = { HEAT: [0, 4], COOLING: [0, 6], BUOYANCY: [0, 500],
      WEIGHT: [0, 300], VISCOSITY: [0, 30], EDGE_SPIN: [-250, 250] };
    var physics = Object.assign({}, physicsDefaults);
    var physicsTarget = Object.assign({}, physicsDefaults);
    var physicsTransition = 0;
    var thermalStyle={glow:0,waterCooling:0};
    var wetTexture=null,wetActive=false;
    function setWetField(field){
      wetActive=!!field;if(!field || !ready)return;
      gl.activeTexture(gl.TEXTURE5);
      if(!wetTexture){wetTexture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,wetTexture);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);}
      else gl.bindTexture(gl.TEXTURE_2D,wetTexture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,field.width,field.height,0,gl.RGBA,gl.UNSIGNED_BYTE,field.pixels);
    }
    function setThermalStyle(values){values=values || {};thermalStyle.glow=Math.max(0,Math.min(1,Number(values.glow)||0));thermalStyle.waterCooling=Math.max(0,Math.min(60,Number(values.waterCooling)||0));return Object.assign({},thermalStyle);}
    function setPhysics(values, seconds) {
      values = values || {};
      for (var key in physicsDefaults) {
        var value = Number(values[key]);
        if (values[key] == null || !Number.isFinite(value)) value = physicsDefaults[key];
        physicsTarget[key] = Math.max(physicsLimits[key][0], Math.min(physicsLimits[key][1], value));
      }
      physicsTransition = Number.isFinite(seconds) ? Math.max(0, Math.min(5, seconds)) : 0.35;
      if (!physicsTransition) Object.assign(physics, physicsTarget);
      return getPhysics();
    }
    function getPhysics() { return Object.assign({}, physicsTarget); }

    var dye, velocity, divergence, curl, pressure;
    // Optional species solver. Ordinary game smoke never installs this hook.
    var gasTransport = null, combustionAppearance = null, combustionOwner = null;
    function setCombustionAppearance(field, owner) {
      if(field || !owner || combustionOwner===owner){combustionAppearance=field || null;combustionOwner=field?owner:null;}
    }
    function gasContext() {
      if (!ready || !ext.isWebGL2) return null;
      settle();
      ensureObstacleTexture();
      return {gl:gl,velocity:velocity,dye:dye,obstacle:obstacleTexture,obstacleRevision:obstacleRevision,wet:wetTexture,
        wetActive:wetActive,liquid:liquidTexture,liquidActive:liquidActive,liquidScale:[liquidScaleX,liquidScaleY],liquidSampleAge:liquidSampleAge,
        moving:movingBoundary,movingActive:movingActive,draw:blit,canvas:canvas};
    }
    function setGasTransport(callback,owner) {
      if(!owner || gasTransport===owner)gasTransport=callback || null;
      return gasContext();
    }
    var flowSample = null, flowProgram = null, flowValues = null, lastStepDt = 0;
    var temperatureSample=null,temperatureProgram=null,temperatureBytes=null,temperatureValues=null,heatSourceProgram=null;
    var copyProgram, clearProgram, splatProgram, splatAddProgram, pressurePairProgram, advectionProgram,
        divergenceProgram, curlProgram, vorticityProgram, pressureProgram,
        gradientSubtractProgram, scrollProgram;
    var displayMaterial;
    var openRightPrograms = null;
    var blit, merged = false;
    var blitQuadVBO = null;  // v10.88 — exposed so other helpers can restore the buffer state
    var obstacleTexture = null;
    var obstacleRevision = 0;
    var obstacleSrcCanvas = null;
    var obstacleWidth = 0, obstacleHeight = 0;
    var movingBoundary = null, movingActive = false;
    var movingProgram = null, movingVBO = null, movingCapacity = 0;
    var movingPositionLoc = -1, movingVelocityLoc = -1;
    var movingVerts = new Float32Array(0);
    var movingHistory = new WeakMap();
    var liquidTexture = null, liquidActive = false, liquidSampleAge = 0;
    var liquidFieldW = 0, liquidFieldH = 0, liquidTextureDirty = false;
    var liquidScaleX = 0, liquidScaleY = 0;
    var liquidField = new Float32Array(0), liquidPixels = new Uint8Array(0);
    var liquidWeightsX = new Float32Array(3), liquidWeightsY = new Float32Array(3);
  
    // --- WebGL context / format negotiation -------------------------
    function getWebGLContext (cnv) {
      var params = { alpha: true, depth: false, stencil: false, antialias: false, preserveDrawingBuffer: false, premultipliedAlpha: false };
      var glCtx = cnv.getContext('webgl2', params);
      var isWebGL2 = !!glCtx;
      if (!isWebGL2) glCtx = cnv.getContext('webgl', params) || cnv.getContext('experimental-webgl', params);
      if (!glCtx) return null;
  
      var halfFloat;
      var supportLinearFiltering;
      if (isWebGL2) {
        glCtx.getExtension('EXT_color_buffer_float');
        supportLinearFiltering = glCtx.getExtension('OES_texture_float_linear');
      } else {
        halfFloat = glCtx.getExtension('OES_texture_half_float');
        supportLinearFiltering = glCtx.getExtension('OES_texture_half_float_linear');
      }
      glCtx.clearColor(0.0, 0.0, 0.0, 0.0);
  
      var halfFloatTexType = isWebGL2 ? glCtx.HALF_FLOAT : (halfFloat && halfFloat.HALF_FLOAT_OES);
      var formatRGBA, formatRG, formatR;
      if (isWebGL2) {
        formatRGBA = getSupportedFormat(glCtx, glCtx.RGBA16F, glCtx.RGBA, halfFloatTexType);
        formatRG   = getSupportedFormat(glCtx, glCtx.RG16F,   glCtx.RG,   halfFloatTexType);
        formatR    = getSupportedFormat(glCtx, glCtx.R16F,    glCtx.RED,  halfFloatTexType);
      } else {
        formatRGBA = getSupportedFormat(glCtx, glCtx.RGBA, glCtx.RGBA, halfFloatTexType);
        formatRG   = getSupportedFormat(glCtx, glCtx.RGBA, glCtx.RGBA, halfFloatTexType);
        formatR    = getSupportedFormat(glCtx, glCtx.RGBA, glCtx.RGBA, halfFloatTexType);
      }
      return { gl: glCtx, ext: { formatRGBA, formatRG, formatR, halfFloatTexType, supportLinearFiltering, isWebGL2 } };
    }
  
    function getSupportedFormat (glCtx, internalFormat, format, type) {
      if (!supportRenderTextureFormat(glCtx, internalFormat, format, type)) {
        switch (internalFormat) {
          case glCtx.R16F:  return getSupportedFormat(glCtx, glCtx.RG16F,   glCtx.RG,   type);
          case glCtx.RG16F: return getSupportedFormat(glCtx, glCtx.RGBA16F, glCtx.RGBA, type);
          default: return null;
        }
      }
      return { internalFormat, format };
    }
  
    function supportRenderTextureFormat (glCtx, internalFormat, format, type) {
      var texture = glCtx.createTexture();
      glCtx.bindTexture(glCtx.TEXTURE_2D, texture);
      glCtx.texParameteri(glCtx.TEXTURE_2D, glCtx.TEXTURE_MIN_FILTER, glCtx.NEAREST);
      glCtx.texParameteri(glCtx.TEXTURE_2D, glCtx.TEXTURE_MAG_FILTER, glCtx.NEAREST);
      glCtx.texParameteri(glCtx.TEXTURE_2D, glCtx.TEXTURE_WRAP_S, glCtx.CLAMP_TO_EDGE);
      glCtx.texParameteri(glCtx.TEXTURE_2D, glCtx.TEXTURE_WRAP_T, glCtx.CLAMP_TO_EDGE);
      glCtx.texImage2D(glCtx.TEXTURE_2D, 0, internalFormat, 4, 4, 0, format, type, null);
      var fbo = glCtx.createFramebuffer();
      glCtx.bindFramebuffer(glCtx.FRAMEBUFFER, fbo);
      glCtx.framebufferTexture2D(glCtx.FRAMEBUFFER, glCtx.COLOR_ATTACHMENT0, glCtx.TEXTURE_2D, texture, 0);
      var supported = glCtx.checkFramebufferStatus(glCtx.FRAMEBUFFER) === glCtx.FRAMEBUFFER_COMPLETE;
      glCtx.deleteFramebuffer(fbo);
      glCtx.deleteTexture(texture);
      return supported;
    }
  
    // --- Shader / Program helpers -----------------------------------
    function compileShader (type, source, keywords) {
      source = addKeywords(source, keywords);
      var shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
        console.error('shader compile failed:', gl.getShaderInfoLog(shader));
      return shader;
    }
  
    function addKeywords (source, keywords) {
      if (!keywords) return source;
      var s = '';
      keywords.forEach(function (k) { s += '#define ' + k + '\n'; });
      return s + source;
    }
  
    function createProgram (vertexShader, fragmentShader) {
      var program = gl.createProgram();
      gl.attachShader(program, vertexShader);
      gl.attachShader(program, fragmentShader);
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS))
        console.error('program link failed:', gl.getProgramInfoLog(program));
      return program;
    }
  
    function getUniforms (program) {
      var uniforms = [];
      var n = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
      for (var i = 0; i < n; i++) {
        var name = gl.getActiveUniform(program, i).name;
        uniforms[name] = gl.getUniformLocation(program, name);
      }
      return uniforms;
    }
  
    function Program (vs, fs) {
      this.program = createProgram(vs, fs);
      this.uniforms = getUniforms(this.program);
    }
    Program.prototype.bind = function () { gl.useProgram(this.program); };
  
    function Material (vs, fsSource) {
      this.vertexShader = vs;
      this.fragmentShaderSource = fsSource;
      this.programs = {};
      this.activeProgram = null;
      this.uniforms = [];
    }
    Material.prototype.setKeywords = function (keywords) {
      var key = keywords.join(',');
      var p = this.programs[key];
      if (!p) {
        var fs = compileShader(gl.FRAGMENT_SHADER, this.fragmentShaderSource, keywords);
        p = createProgram(this.vertexShader, fs);
        this.programs[key] = p;
      }
      if (p === this.activeProgram) return;
      this.uniforms = getUniforms(p);
      this.activeProgram = p;
    };
    Material.prototype.bind = function () { gl.useProgram(this.activeProgram); };
  
    // --- Shader sources (verbatim from Pavel) -----------------------
    var BASE_VS = '\n' +
      'precision highp float;\n' +
      'attribute vec2 aPosition;\n' +
      'varying vec2 vUv;\n' +
      'varying vec2 vL;\n' +
      'varying vec2 vR;\n' +
      'varying vec2 vT;\n' +
      'varying vec2 vB;\n' +
      'uniform highp vec2 texelSize;\n' +
      'void main () {\n' +
      '  vUv = aPosition * 0.5 + 0.5;\n' +
      '  vL = vUv - vec2(texelSize.x, 0.0);\n' +
      '  vR = vUv + vec2(texelSize.x, 0.0);\n' +
      '  vT = vUv + vec2(0.0, texelSize.y);\n' +
      '  vB = vUv - vec2(0.0, texelSize.y);\n' +
      '  gl_Position = vec4(aPosition, 0.0, 1.0);\n' +
      '}\n';
  
    var COPY_FS = '\n' +
      'precision mediump float;\n' +
      'precision mediump sampler2D;\n' +
      'varying highp vec2 vUv;\n' +
      'uniform sampler2D uTexture;\n' +
      'void main () { gl_FragColor = texture2D(uTexture, vUv); }\n';
  
    // Two of the plain pressure steps above in one pass, written out from the
    // field before both. `keep` is the share kept from the last frame, which
    // otherwise takes a pass of its own. Full precision: the sum is 16 deep.
    var PRESSURE_PAIR_FS = '\n' +
      'precision highp float;\n' +
      'precision highp sampler2D;\n' +
      'varying vec2 vUv;\n' +
      'uniform sampler2D uPressure;\n' +
      'uniform sampler2D uDivergence;\n' +
      'uniform vec2 texelSize;\n' +
      'uniform float keep;\n' +
      'float p(float x, float y) { return texture2D(uPressure, vUv + vec2(x, y) * texelSize).x; }\n' +
      'float d(float x, float y) { return texture2D(uDivergence, vUv + vec2(x, y) * texelSize).x; }\n' +
      'void main () {\n' +
      '  float far = p(-2.0, 0.0) + p(2.0, 0.0) + p(0.0, -2.0) + p(0.0, 2.0);\n' +
      '  float corners = p(-1.0, -1.0) + p(-1.0, 1.0) + p(1.0, -1.0) + p(1.0, 1.0);\n' +
      '  float around = d(-1.0, 0.0) + d(1.0, 0.0) + d(0.0, -1.0) + d(0.0, 1.0);\n' +
      '  float pressure = ((far + 2.0 * corners + 4.0 * p(0.0, 0.0)) * keep - around) * 0.0625 - 0.25 * d(0.0, 0.0);\n' +
      '  gl_FragColor = vec4(pressure, 0.0, 0.0, 1.0);\n' +
      '}\n';

    var CLEAR_FS = '\n' +
      'precision mediump float;\n' +
      'precision mediump sampler2D;\n' +
      'varying highp vec2 vUv;\n' +
      'uniform sampler2D uTexture;\n' +
      'uniform float value;\n' +
      'void main () { gl_FragColor = value * texture2D(uTexture, vUv); }\n';
  
    var SPLAT_FS = '\n' +
      'precision highp float;\n' +
      'precision highp sampler2D;\n' +
      'varying vec2 vUv;\n' +
      'uniform sampler2D uTarget;\n' +
      'uniform float aspectRatio;\n' +
      'uniform vec3 color;\n' +
      'uniform float heat;\n' +
      'uniform vec2 point;\n' +
      'uniform float radius;\n' +
      'void main () {\n' +
      '  vec2 p = vUv - point.xy;\n' +
      '  p.x *= aspectRatio;\n' +
      '  vec3 splat = exp(-dot(p, p) / radius) * color;\n' +
      '  vec4 base = texture2D(uTarget, vUv);\n' +
      '  float temperature = min(64.0, base.a + exp(-dot(p, p) / radius) * heat);\n' +
      '  gl_FragColor = vec4(base.rgb + splat, temperature);\n' +
      '}\n';
    // The same puff without the field under it, for adding in place.
    var SPLAT_ADD_FS = '\n' +
      'precision highp float;\n' +
      'varying vec2 vUv;\n' +
      'uniform float aspectRatio;\n' +
      'uniform vec3 color;\n' +
      'uniform vec2 point;\n' +
      'uniform float radius;\n' +
      'void main () {\n' +
      '  vec2 p = vUv - point.xy;\n' +
      '  p.x *= aspectRatio;\n' +
      '  gl_FragColor = vec4(exp(-dot(p, p) / radius) * color, 0.0);\n' +
      '}\n';
  
    var ADVECTION_FS = '\n' +
      'precision highp float;\n' +
      'precision highp sampler2D;\n' +
      'varying vec2 vUv;\n' +
      'uniform sampler2D uVelocity;\n' +
      'uniform sampler2D uSource;\n' +
      'uniform sampler2D uObstacle;\n' +
      'uniform sampler2D uMoving;\n' +
      'uniform float useMoving;\n' +
      'uniform sampler2D uLiquid;\n' +
      'uniform float useLiquid;\n' +
      'uniform float liquidBarrier;\n' +
      'uniform vec2 liquidVelocityScale;\n' +
      'uniform float velocityPass;\n' +
      'uniform vec2 texelSize;\n' +
      'uniform vec2 dyeTexelSize;\n' +
      'uniform float dt;\n' +
      'uniform float dissipation;\n' +
      'uniform float cooling;\n' +
      'uniform float waterCooling;\n' +
      'uniform sampler2D uWet;\n' +
      'uniform float useWet;\n' +
      'uniform float useObstacle;\n' +
      'uniform float u_wind_x;\n' +
      'uniform float u_wind_above_y;\n' +
      'bool blocked(vec2 uv) {\n' +
      '  return (useObstacle > 0.5 && texture2D(uObstacle, uv).a > 0.5)\n' +
      '    || (useLiquid > 0.5 && texture2D(uLiquid, uv).b > 0.6);\n' +
      '}\n' +
      'vec4 bilerp (sampler2D sam, vec2 uv, vec2 tsize) {\n' +
      '  vec2 st = uv / tsize - 0.5;\n' +
      '  vec2 iuv = floor(st);\n' +
      '  vec2 fuv = fract(st);\n' +
      '  vec4 a = texture2D(sam, (iuv + vec2(0.5, 0.5)) * tsize);\n' +
      '  vec4 b = texture2D(sam, (iuv + vec2(1.5, 0.5)) * tsize);\n' +
      '  vec4 c = texture2D(sam, (iuv + vec2(0.5, 1.5)) * tsize);\n' +
      '  vec4 d = texture2D(sam, (iuv + vec2(1.5, 1.5)) * tsize);\n' +
      '  return mix(mix(a, b, fuv.x), mix(c, d, fuv.x), fuv.y);\n' +
      '}\n' +
      'void main () {\n' +
      // A water seal excludes air. Opt in only for this apparatus; other
      // scenes retain their continuous entrainment and dye-in-wake behavior.
      '  if (liquidBarrier > 0.5 && blocked(vUv)) { gl_FragColor = vec4(0.0); return; }\n' +
      '  if (useObstacle > 0.5 && texture2D(uObstacle, vUv).a > 0.5) {\n' +
      '    gl_FragColor = vec4(0.0);\n' +
      '    return;\n' +
      '  }\n' +
      // Moving solids prescribe air velocity. Dye is extended through their
      // ghost cells, never zeroed by a changing silhouette. The pressure solve
      // below drives the exterior flow; the display pass occludes the interior.
      '  if (useMoving > 0.5 && velocityPass > 0.5) {\n' +
      '    vec4 body = texture2D(uMoving, vUv);\n' +
      '    if (body.a > 0.5) { gl_FragColor = vec4(body.xy / texelSize, 0.0, 1.0); return; }\n' +
      '  }\n' +
      '  float windDrift = (vUv.y >= u_wind_above_y) ? dt * u_wind_x : 0.0;\n' +
      '#ifdef MANUAL_FILTERING\n' +
      '  vec2 coord = vUv - dt * bilerp(uVelocity, vUv, texelSize).xy * texelSize - vec2(windDrift, 0.0);\n' +
      '  vec4 result = bilerp(uSource, coord, dyeTexelSize);\n' +
      '#else\n' +
      '  vec2 coord = vUv - dt * texture2D(uVelocity, vUv).xy * texelSize - vec2(windDrift, 0.0);\n' +
      '  vec4 result = texture2D(uSource, coord);\n' +
      '#endif\n' +
      // Clip the backtrace at the actual water/wall boundary, including at
      // fast fan speeds. Sampling the far side would tunnel through a seal.
      '  if (liquidBarrier > 0.5) {\n' +
      '    vec2 travel = coord - vUv;\n' +
      '    float steps = max(1.0, ceil(max(abs(travel.x / texelSize.x), abs(travel.y / texelSize.y)) * 2.0));\n' +
      '    steps = min(32.0, steps);\n' +
      '    vec2 clear = vUv;\n' +
      '    for (int i = 1; i <= 32; i++) {\n' +
      '      if (float(i) > steps) break;\n' +
      '      vec2 next = vUv + travel * float(i) / steps;\n' +
      '      if (blocked(next)) { coord = clear; break; }\n' +
      '      clear = next;\n' +
      '    }\n' +
      '#ifdef MANUAL_FILTERING\n' +
      '    result = bilerp(uSource, coord, dyeTexelSize);\n' +
      '#else\n' +
      '    result = texture2D(uSource, coord);\n' +
      '#endif\n' +
      '  }\n' +
      '  if (coord.x < 0.0 || coord.x > 1.0 || coord.y < 0.0 || coord.y > 1.0) {\n' +
      '    gl_FragColor = vec4(0.0);\n' +
      '    return;\n' +
      '  }\n' +
      '  float decay = 1.0 + dissipation * dt;\n' +
      '  float temperature = result.a;\n' +
      '  result /= decay;\n' +
      '  if (velocityPass < 0.5) result.a = temperature * exp(-cooling * dt);\n' +
      '  if (velocityPass < 0.5 && waterCooling > 0.0 && useLiquid > 0.5) result.a *= exp(-waterCooling * texture2D(uLiquid, vUv).b * dt);\n' +
      '  if (velocityPass < 0.5 && useWet > 0.5 && texture2D(uWet, vUv).b > 0.5) result.a = 0.0;\n' +
      '  if (useLiquid > 0.5 && velocityPass > 0.5) {\n' +
      '    vec4 water = texture2D(uLiquid, vUv);\n' +
      '    vec2 target = (water.rg * 255.0 - 128.0) / 127.0 * liquidVelocityScale / texelSize;\n' +
      '    target = clamp(target, vec2(-1.0 / dt), vec2(1.0 / dt));\n' +
      '    result.xy = mix(result.xy, target, water.b * (1.0 - exp(-12.0 * dt)));\n' +
      '  }\n' +
      '  gl_FragColor = result;\n' +
      '}\n';
  
    // Reflected solid velocities and Neumann pressure boundaries are opt-in.
    // The default preserves the game's existing smoke projection.
    var SOLID_BOUNDARY_GLSL =
      'uniform sampler2D uLiquid;\n' +
      'uniform float useLiquid;\n' +
      'uniform float liquidBarrier;\n' +
      'uniform sampler2D uMoving;\n' +
      'uniform float useMoving;\n' +
      'uniform float solidProjection;\n' +
      'uniform highp vec2 texelSize;\n' +
      'vec3 solidAt(vec2 uv) {\n' +
      '#ifdef OPEN_RIGHT\n' +
      '  if (uv.x > 1.0 && uv.y >= 0.0 && uv.y <= 1.0) return vec3(0.0);\n' +
      '#endif\n' +
      '  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return vec3(0.0, 0.0, 1.0);\n' +
      '  if (useObstacle > 0.5 && texture2D(uObstacle, uv).a > 0.5) return vec3(0.0, 0.0, 1.0);\n' +
      '  if (liquidBarrier > 0.5 && useLiquid > 0.5 && texture2D(uLiquid, uv).b > 0.6) return vec3(0.0, 0.0, 1.0);\n' +
      '  vec4 body = texture2D(uMoving, uv);\n' +
      '  if (useMoving > 0.5 && body.a > 0.5) return vec3(body.xy / texelSize, 1.0);\n' +
      '  return vec3(0.0);\n' +
      '}\n';

    var DIVERGENCE_FS = '\n' +
      'precision mediump float;\n' +
      'precision mediump sampler2D;\n' +
      'varying highp vec2 vUv;\n' +
      'varying highp vec2 vL;\n' +
      'varying highp vec2 vR;\n' +
      'varying highp vec2 vT;\n' +
      'varying highp vec2 vB;\n' +
      'uniform sampler2D uVelocity;\n' +
      'uniform sampler2D uObstacle;\n' +
      'uniform float useObstacle;\n' +
      SOLID_BOUNDARY_GLSL +
      'void main () {\n' +
      '  float L = texture2D(uVelocity, vL).x;\n' +
      '  float R = texture2D(uVelocity, vR).x;\n' +
      '  float T = texture2D(uVelocity, vT).y;\n' +
      '  float B = texture2D(uVelocity, vB).y;\n' +
      '  vec2 C = texture2D(uVelocity, vUv).xy;\n' +
      '  if (vL.x < 0.0) { L = -C.x; }\n' +
      '#ifdef OPEN_RIGHT\n' +
      '  if (vR.x > 1.0) { R = C.x; }\n' +
      '#else\n' +
      '  if (vR.x > 1.0) { R = -C.x; }\n' +
      '#endif\n' +
      '  if (vT.y > 1.0) { T = -C.y; }\n' +
      '  if (vB.y < 0.0) { B = -C.y; }\n' +
      '  if (solidProjection > 0.5) {\n' +
      '    if (solidAt(vUv).z > 0.5) { gl_FragColor = vec4(0.0); return; }\n' +
      '    vec3 l = solidAt(vL), r = solidAt(vR), t = solidAt(vT), b = solidAt(vB);\n' +
      '    if (l.z > 0.5) L = 2.0 * l.x - C.x;\n' +
      '    if (r.z > 0.5) R = 2.0 * r.x - C.x;\n' +
      '    if (t.z > 0.5) T = 2.0 * t.y - C.y;\n' +
      '    if (b.z > 0.5) B = 2.0 * b.y - C.y;\n' +
      '  }\n' +
      '  float div = 0.5 * (R - L + T - B);\n' +
      '  gl_FragColor = vec4(div, 0.0, 0.0, 1.0);\n' +
      '}\n';
  
    var CURL_FS = '\n' +
      'precision mediump float;\n' +
      'precision mediump sampler2D;\n' +
      'varying highp vec2 vUv;\n' +
      'varying highp vec2 vL;\n' +
      'varying highp vec2 vR;\n' +
      'varying highp vec2 vT;\n' +
      'varying highp vec2 vB;\n' +
      'uniform sampler2D uVelocity;\n' +
      'void main () {\n' +
      '  float L = texture2D(uVelocity, vL).y;\n' +
      '  float R = texture2D(uVelocity, vR).y;\n' +
      '  float T = texture2D(uVelocity, vT).x;\n' +
      '  float B = texture2D(uVelocity, vB).x;\n' +
      '  float vorticity = R - L - T + B;\n' +
      '  gl_FragColor = vec4(0.5 * vorticity, 0.0, 0.0, 1.0);\n' +
      '}\n';
  
    var VORTICITY_FS = '\n' +
      'precision highp float;\n' +
      'precision highp sampler2D;\n' +
      'varying vec2 vUv;\n' +
      'varying vec2 vL;\n' +
      'varying vec2 vR;\n' +
      'varying vec2 vT;\n' +
      'varying vec2 vB;\n' +
      'uniform sampler2D uVelocity;\n' +
      'uniform sampler2D uCurl;\n' +
      'uniform sampler2D uDye;\n' +
      'uniform vec3 materialForces;\n' +
      'uniform float viscosity;\n' +
      'uniform sampler2D uMoving;\n' +
      'uniform float useMoving;\n' +
      'uniform sampler2D uLiquid;\n' +
      'uniform float useLiquid;\n' +
      'uniform vec2 liquidVelocityScale;\n' +
      'uniform vec2 texelSize;\n' +
      'uniform float curl;\n' +
      'uniform float dt;\n' +
      'float density(vec2 uv) {\n' +
      '  vec3 c = texture2D(uDye, uv).rgb;\n' +
      '  float d = max(c.r, max(c.g, c.b)); return d / (1.0 + d);\n' +
      '}\n' +
      '#ifdef CURL_HERE\n' +
      'vec2 at(float x, float y) { return texture2D(uVelocity, vUv + vec2(x, y) * texelSize).xy; }\n' +
      '#endif\n' +
      'void main () {\n' +
      '#ifdef CURL_HERE\n' +
      '  vec2 c = at(0.0, 0.0), l = at(-1.0, 0.0), r = at(1.0, 0.0), b = at(0.0, -1.0), t = at(0.0, 1.0);\n' +
      '  vec2 lb = at(-1.0, -1.0), lt = at(-1.0, 1.0), rb = at(1.0, -1.0), rt = at(1.0, 1.0);\n' +
      '  float L = 0.5 * (c.y - at(-2.0, 0.0).y - lt.x + lb.x);\n' +
      '  float R = 0.5 * (at(2.0, 0.0).y - c.y - rt.x + rb.x);\n' +
      '  float T = 0.5 * (rt.y - lt.y - at(0.0, 2.0).x + c.x);\n' +
      '  float B = 0.5 * (rb.y - lb.y - c.x + at(0.0, -2.0).x);\n' +
      '  float C = 0.5 * (r.y - l.y - t.x + b.x);\n' +
      '#else\n' +
      '  float L = texture2D(uCurl, vL).x;\n' +
      '  float R = texture2D(uCurl, vR).x;\n' +
      '  float T = texture2D(uCurl, vT).x;\n' +
      '  float B = texture2D(uCurl, vB).x;\n' +
      '  float C = texture2D(uCurl, vUv).x;\n' +
      '#endif\n' +
      '  vec2 force = 0.5 * vec2(abs(T) - abs(B), abs(R) - abs(L));\n' +
      '  force /= length(force) + 0.0001;\n' +
      '  force *= curl * C;\n' +
      '  force.y *= -1.0;\n' +
      '  vec2 velocity = texture2D(uVelocity, vUv).xy;\n' +
      // Convex explicit diffusion stays bounded at every supported time step.
      '  if (viscosity > 0.0) {\n' +
      '    vec2 mean = (texture2D(uVelocity, vL).xy + texture2D(uVelocity, vR).xy\n' +
      '      + texture2D(uVelocity, vT).xy + texture2D(uVelocity, vB).xy) * 0.25;\n' +
      '    velocity = mix(velocity, mean, 1.0 - exp(-viscosity * dt));\n' +
      '  }\n' +
      '  if (any(notEqual(materialForces, vec3(0.0)))) {\n' +
      '    float heat = texture2D(uDye, vUv).a;\n' +
      '    force.y += materialForces.x * heat / (1.0 + abs(heat)) - materialForces.y * density(vUv);\n' +
      // An optional chiral force follows the dye boundary. It stirs actual
      // velocity, which the pressure solve projects with all other forces.
      '    if (materialForces.z != 0.0) {\n' +
      '      vec2 gradient = 0.5 * vec2(density(vR) - density(vL), density(vT) - density(vB));\n' +
      '      force += materialForces.z * vec2(-gradient.y, gradient.x);\n' +
      '    }\n' +
      '  }\n' +
      '  velocity += force * dt;\n' +
      '  velocity = min(max(velocity, -1000.0), 1000.0);\n' +
      // Limit air travel to one simulation cell per step. Fast water keeps
      // its own speed; an unresolved air impulse would compress the smoke.
      '  if (useLiquid > 0.5) {\n' +
      '    vec4 water = texture2D(uLiquid, vUv);\n' +
      '    vec2 target = (water.rg * 255.0 - 128.0) / 127.0 * liquidVelocityScale / texelSize;\n' +
      '    target = clamp(target, vec2(-1.0 / dt), vec2(1.0 / dt));\n' +
      '    float follow = water.b * (1.0 - exp(-24.0 * dt));\n' +
      '    velocity = mix(velocity, target, follow);\n' +
      '  }\n' +
      // Prescribe gel velocity before divergence is measured. Pressure then
      // redirects the air around it; this shares the existing vorticity pass.
      '  if (useMoving > 0.5) {\n' +
      '    vec4 body = texture2D(uMoving, vUv);\n' +
      '    if (body.a > 0.5) velocity = body.xy / texelSize;\n' +
      '  }\n' +
      '  gl_FragColor = vec4(velocity, 0.0, 1.0);\n' +
      '}\n';
  
    var PRESSURE_FS = '\n' +
      'precision mediump float;\n' +
      'precision mediump sampler2D;\n' +
      'varying highp vec2 vUv;\n' +
      'varying highp vec2 vL;\n' +
      'varying highp vec2 vR;\n' +
      'varying highp vec2 vT;\n' +
      'varying highp vec2 vB;\n' +
      'uniform sampler2D uPressure;\n' +
      'uniform sampler2D uDivergence;\n' +
      'uniform float solidPhase;\n' +
      'uniform sampler2D uObstacle;\n' +
      'uniform float useObstacle;\n' +
      SOLID_BOUNDARY_GLSL +
      'void main () {\n' +
      '  float L = texture2D(uPressure, vL).x;\n' +
      '  float R = texture2D(uPressure, vR).x;\n' +
      '  float T = texture2D(uPressure, vT).x;\n' +
      '  float B = texture2D(uPressure, vB).x;\n' +
      '  float C = texture2D(uPressure, vUv).x;\n' +
      // Zero exterior pressure at the outlet face. Its ghost cell mirrors
      // the interior pressure about zero instead of extending a closed wall.
      '#ifdef OPEN_RIGHT\n' +
      '  if (vR.x > 1.0) R = -C;\n' +
      '#endif\n' +
      '  float divergence = texture2D(uDivergence, vUv).x;\n' +
      '  float pressure = (L + R + B + T - divergence) * 0.25;\n' +
      '  if (solidProjection > 0.5) {\n' +
      '    if (solidAt(vUv).z > 0.5) { gl_FragColor = vec4(0.0); return; }\n' +
      '    float phase = mod(floor(vUv.x / texelSize.x) + floor(vUv.y / texelSize.y), 2.0);\n' +
      '    if (abs(phase - solidPhase) > 0.5) { gl_FragColor = vec4(C, 0.0, 0.0, 1.0); return; }\n' +
      '    vec4 walls = vec4(solidAt(vL).z, solidAt(vR).z, solidAt(vB).z, solidAt(vT).z);\n' +
      '    float count = 4.0 - dot(walls, vec4(1.0));\n' +
      '#ifdef OPEN_RIGHT\n' +
      '    if (vR.x > 1.0) { R = 0.0; count += 1.0; }\n' +
      '#endif\n' +
      '    pressure = (dot(vec4(L, R, B, T), vec4(1.0) - walls) - divergence) / max(count, 1.0);\n' +
      '    pressure = mix(C, pressure, 1.85);\n' +
      '  }\n' +
      '  gl_FragColor = vec4(pressure, 0.0, 0.0, 1.0);\n' +
      '}\n';
  
    var GRADIENT_SUBTRACT_FS = '\n' +
      'precision mediump float;\n' +
      'precision mediump sampler2D;\n' +
      'varying highp vec2 vUv;\n' +
      'varying highp vec2 vL;\n' +
      'varying highp vec2 vR;\n' +
      'varying highp vec2 vT;\n' +
      'varying highp vec2 vB;\n' +
      'uniform sampler2D uPressure;\n' +
      'uniform sampler2D uVelocity;\n' +
      'uniform sampler2D uObstacle;\n' +
      'uniform float useObstacle;\n' +
      SOLID_BOUNDARY_GLSL +
      'void main () {\n' +
      '  if (solidProjection > 0.5) {\n' +
      '    vec3 boundary = solidAt(vUv);\n' +
      '    if (boundary.z > 0.5) { gl_FragColor = vec4(boundary.xy, 0.0, 1.0); return; }\n' +
      '  }\n' +
      '  if (useObstacle > 0.5 && texture2D(uObstacle, vUv).a > 0.5) {\n' +
      '    gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);\n' +
      '    return;\n' +
      '  }\n' +
      '  float L = texture2D(uPressure, vL).x;\n' +
      '  float R = texture2D(uPressure, vR).x;\n' +
      '  float T = texture2D(uPressure, vT).x;\n' +
      '  float B = texture2D(uPressure, vB).x;\n' +
      '  if (solidProjection > 0.5) {\n' +
      '    float center = texture2D(uPressure, vUv).x;\n' +
      '    if (solidAt(vL).z > 0.5) L = center;\n' +
      '    if (solidAt(vR).z > 0.5) R = center;\n' +
      '    if (solidAt(vT).z > 0.5) T = center;\n' +
      '    if (solidAt(vB).z > 0.5) B = center;\n' +
      '  }\n' +
      '#ifdef OPEN_RIGHT\n' +
      '  if (vR.x > 1.0) R = -texture2D(uPressure, vUv).x;\n' +
      '#endif\n' +
      '  vec2 velocity = texture2D(uVelocity, vUv).xy;\n' +
      '  velocity.xy -= vec2(R - L, T - B) * (solidProjection > 0.5 ? 0.5 : 1.0);\n' +
      '  velocity = min(max(velocity, -1000.0), 1000.0);\n' +
      '  gl_FragColor = vec4(velocity, 0.0, 1.0);\n' +
      '}\n';
  
    // Display shader: render dye as RGBA with optional shading, then
    // multiply by an obstacle mask (transparent inside obstacles).
    var SCROLL_FS = '\n' +
      'precision mediump float;\n' +
      'precision mediump sampler2D;\n' +
      'varying highp vec2 vUv;\n' +
      'uniform sampler2D uTexture;\n' +
      'uniform vec2 offset;\n' +
      'void main () {\n' +
      '  vec2 uv = vUv + offset;\n' +
      '  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {\n' +
      '    gl_FragColor = vec4(0.0);\n' +
      '  } else {\n' +
      '    gl_FragColor = texture2D(uTexture, uv);\n' +
      '  }\n' +
      '}\n';
  
    var DISPLAY_FS = '\n' +
      'precision highp float;\n' +
      'precision highp sampler2D;\n' +
      'varying vec2 vUv;\n' +
      'varying vec2 vL;\n' +
      'varying vec2 vR;\n' +
      'varying vec2 vT;\n' +
      'varying vec2 vB;\n' +
      'uniform sampler2D uTexture;\n' +
      'uniform sampler2D uObstacle;\n' +
      'uniform sampler2D uMoving;\n' +
      'uniform float useMoving;\n' +
      'uniform sampler2D uLiquid;\n' +
      'uniform float useLiquid;\n' +
      'uniform vec2 liquidVelocityScale;\n' +
      'uniform vec2 movingTexelSize;\n' +
      'uniform vec2 texelSize;\n' +
      'uniform float useObstacle;\n' +
      'uniform float opticalDensity;\n' +
      'uniform float opticalBrightness;\n' +
      'uniform float opticalAbsorption;\n' +
      'uniform float edgeSharpness;\n' +
      'uniform float heatGlow;\n' +
      'uniform sampler2D uCombustion;\n' +
      'uniform float useCombustion;\n' +
      'uniform vec2 combustionTexelSize;\n' +
      'float combustionLight(vec2 p) {\n' +
      '  vec2 g = p / combustionTexelSize - 0.5, f = fract(g);\n' +
      '  vec2 b = (floor(g) + 0.5) * combustionTexelSize;\n' +
      '  return mix(mix(texture2D(uCombustion, b).r, texture2D(uCombustion, b + vec2(combustionTexelSize.x, 0.0)).r, f.x),\n' +
      '    mix(texture2D(uCombustion, b + vec2(0.0, combustionTexelSize.y)).r, texture2D(uCombustion, b + combustionTexelSize).r, f.x), f.y);\n' +
      '}\n' +
      'void main () {\n' +
      '  vec3 cc = texture2D(uTexture, vUv).rgb;\n' +
      '  vec3 lc = texture2D(uTexture, vL).rgb;\n' +
      '  vec3 rc = texture2D(uTexture, vR).rgb;\n' +
      '  vec3 tc = texture2D(uTexture, vT).rgb;\n' +
      '  vec3 bc = texture2D(uTexture, vB).rgb;\n' +
      '  vec3 c = cc * 0.56 + (lc + rc + tc + bc) * 0.11;\n' +
      '  if (edgeSharpness > 0.0 && useCombustion < 0.5) c = mix(c, cc, edgeSharpness);\n' +
      // Empty dye remains transparent after lighting and either obstacle mask.
      // Test all five taps so the edge filter keeps its existing footprint.
      '  float emission = useCombustion > 0.5 ? combustionLight(vUv) : 0.0;\n' +
      '  float combustionAlpha = 0.0;\n' +
      '  if (all(equal(c, vec3(0.0))) && emission == 0.0) { gl_FragColor = vec4(0.0); return; }\n' +
      // Fading dye never quite reaches zero. Alpha is at most the density
      // below, so anything here rounds to a clear 8-bit pixel.
      '  if (useCombustion < 0.5 && heatGlow <= 0.0 && max(c.r, max(c.g, c.b)) * (opticalDensity > 0.5 ? max(1.0, opticalAbsorption) : 1.0) < 0.0019) { gl_FragColor = vec4(0.0); return; }\n' +
      '#ifdef SHADING\n' +
      '  float dx = length(rc) - length(lc);\n' +
      '  float dy = length(tc) - length(bc);\n' +
      '  vec3 n = normalize(vec3(dx, dy, length(texelSize)));\n' +
      '  vec3 l = vec3(0.0, 0.0, 1.0);\n' +
      '  float diffuse = clamp(dot(n, l) + 0.7, 0.7, 1.0);\n' +
      '  c *= diffuse;\n' +
      '#endif\n' +
      '  if (heatGlow > 0.0 && useCombustion < 0.5) {\n' +
      '    float heat = max(0.0, texture2D(uTexture, vUv).a);\n' +
      '    float hot = smoothstep(0.18, 1.3, heat) * heatGlow;\n' +
      '    vec3 flame = mix(vec3(0.32, 0.035, 0.012), vec3(0.9, 0.28, 0.045), smoothstep(0.2, 1.1, heat));\n' +
      '    flame = mix(flame, vec3(0.98, 0.72, 0.16), smoothstep(1.1, 2.6, heat));\n' +
      '    flame = mix(flame, vec3(0.96, 0.93, 0.85), smoothstep(2.6, 5.0, heat));\n' +
      '    c = mix(c, flame * min(1.0, max(c.r, max(c.g, c.b)) * 3.0 + hot * 0.6), hot);\n' +
      '  }\n' +
      // Optical products have their own fine field. Warm exhaust is not light.
      '  if (useCombustion > 0.5) {\n' +
      '    float density = max(c.r, max(c.g, c.b));\n' +
      '    float smokeAlpha = 1.0 - exp(-density * 7.0);\n' +
      '    vec3 smoke = density > 0.0 ? c / density * 0.48 : vec3(0.0);\n' +
      '    float fireAlpha = (1.0 - exp(-emission * 2.0)) * smoothstep(0.04, 0.12, emission);\n' +
      '    vec3 flame = mix(vec3(0.68, 0.12, 0.025), vec3(0.98, 0.58, 0.10), smoothstep(0.1, 0.9, emission));\n' +
      '    flame = mix(flame, vec3(0.98, 0.93, 0.77), smoothstep(0.9, 2.8, emission));\n' +
      '    combustionAlpha = fireAlpha + smokeAlpha * (1.0 - fireAlpha);\n' +
      '    c = (smoke * smokeAlpha * (1.0 - fireAlpha) + flame * fireAlpha) / max(combustionAlpha, 0.00001);\n' +
      '  }\n' +
      '  vec3 unmasked = c;\n' +
      '  float visibility = 1.0;\n' +
      '  float obstacle = useObstacle > 0.5 ? texture2D(uObstacle, vUv).a : 0.0;\n' +
      '  visibility *= 1.0 - smoothstep(0.35, 0.85, obstacle);\n' +
      '  c *= 1.0 - smoothstep(0.35, 0.85, obstacle);\n' +
      // The low-resolution collision mask is visible THROUGH translucent gel.
      // Feather its coverage in this existing display pass, without sharpening
      // it back into a stair-stepped inner silhouette. Simulation reads stay exact.
      '  if (useMoving > 0.5) {\n' +
      '    vec2 d = movingTexelSize * 1.25;\n' +
      '    float coverage = texture2D(uMoving, vUv).a * 0.25;\n' +
      '    coverage += (texture2D(uMoving, vUv + vec2(d.x, 0.0)).a\n' +
      '      + texture2D(uMoving, vUv - vec2(d.x, 0.0)).a\n' +
      '      + texture2D(uMoving, vUv + vec2(0.0, d.y)).a\n' +
      '      + texture2D(uMoving, vUv - vec2(0.0, d.y)).a) * 0.125;\n' +
      '    coverage += (texture2D(uMoving, vUv + d).a\n' +
      '      + texture2D(uMoving, vUv - d).a\n' +
      '      + texture2D(uMoving, vUv + vec2(d.x, -d.y)).a\n' +
      '      + texture2D(uMoving, vUv + vec2(-d.x, d.y)).a) * 0.0625;\n' +
      '    visibility *= 1.0 - coverage;\n' +
      '    c *= 1.0 - coverage;\n' +
      '  }\n' +
      // Water only occludes the displayed dye. Its motion never deletes dye
      // from the simulation, so smoke rolls back into the wake after a splash.
      '  if (useLiquid > 0.5) {\n' +
      '    visibility *= 1.0 - texture2D(uLiquid, vUv).a;\n' +
      '    c *= 1.0 - texture2D(uLiquid, vUv).a;\n' +
      '  }\n' +
      '  float a = useCombustion > 0.5 ? combustionAlpha * visibility : max(c.r, max(c.g, c.b));\n' +
      // Straight-alpha absorption preserves hue in dense experimental smoke.
      // Legacy materials retain their original RGB/alpha transfer exactly.
      '  if (opticalDensity > 0.5 && useCombustion < 0.5) {\n' +
      '    float density = max(unmasked.r, max(unmasked.g, unmasked.b));\n' +
      '    c = opticalBrightness * unmasked / max(density, 0.0001);\n' +
      '    a = (1.0 - exp(-density * opticalAbsorption)) * visibility;\n' +
      '  }\n' +
      // Sharpen the smoke's opacity before applying coverage. Solid/water/gel
      // silhouettes must keep their own antialiasing even at full definition.
      '  if (edgeSharpness > 0.0 && useCombustion < 0.5) {\n' +
      '    float density = max(unmasked.r, max(unmasked.g, unmasked.b));\n' +
      '    float baseAlpha = opticalDensity > 0.5 ? 1.0 - exp(-density * opticalAbsorption) : clamp(density, 0.0, 1.0);\n' +
      '    a = mix(baseAlpha, smoothstep(0.06, 0.72, baseAlpha), edgeSharpness) * visibility;\n' +
      '  }\n' +
      '  if (useCombustion > 0.5) c = unmasked;\n' +
      '  gl_FragColor = vec4(c, a);\n' +
      '}\n';
  
    // --- FBO helpers ------------------------------------------------
    function createFBO (w, h, internalFormat, format, type, param) {
      gl.activeTexture(gl.TEXTURE0);
      var texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, param);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, param);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, w, h, 0, format, type, null);
      var fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      gl.viewport(0, 0, w, h);
      gl.clear(gl.COLOR_BUFFER_BIT);
      return {
        texture: texture,
        fbo: fbo,
        width: w,
        height: h,
        texelSizeX: 1.0 / w,
        texelSizeY: 1.0 / h,
        attach: function (id) {
          gl.activeTexture(gl.TEXTURE0 + id);
          gl.bindTexture(gl.TEXTURE_2D, texture);
          return id;
        }
      };
    }
  
    function createDoubleFBO (w, h, internalFormat, format, type, param) {
      var fbo1 = createFBO(w, h, internalFormat, format, type, param);
      var fbo2 = createFBO(w, h, internalFormat, format, type, param);
      return {
        width: w,
        height: h,
        texelSizeX: fbo1.texelSizeX,
        texelSizeY: fbo1.texelSizeY,
        get read () { return fbo1; },
        set read (v) { fbo1 = v; },
        get write () { return fbo2; },
        set write (v) { fbo2 = v; },
        swap: function () { var t = fbo1; fbo1 = fbo2; fbo2 = t; }
      };
    }
  
    function getResolution (resolution) {
      var aspectRatio = gl.drawingBufferWidth / gl.drawingBufferHeight;
      if (aspectRatio < 1) aspectRatio = 1.0 / aspectRatio;
      var min = Math.round(resolution);
      var max = Math.round(resolution * aspectRatio);
      if (gl.drawingBufferWidth > gl.drawingBufferHeight)
        return { width: max, height: min };
      return { width: min, height: max };
    }
  
    function deleteFBO (target) {
      if (!target) return;
      gl.deleteFramebuffer(target.fbo);
      gl.deleteTexture(target.texture);
    }

    function initFramebuffers () {
      var simRes = getResolution(config.SIM_RESOLUTION);
      var dyeRes = getResolution(config.DYE_RESOLUTION);
      var texType = ext.halfFloatTexType;
      var rgba = ext.formatRGBA;
      var rg   = ext.formatRG;
      var r    = ext.formatR;
      var filtering = ext.supportLinearFiltering ? gl.LINEAR : gl.NEAREST;
      sliding = false; puffCount = 0;
      gl.disable(gl.BLEND);
      // A resize resets the fields. Release their previous GPU allocations.
      if (dye) { deleteFBO(dye.read); deleteFBO(dye.write); }
      if (velocity) { deleteFBO(velocity.read); deleteFBO(velocity.write); }
      deleteFBO(divergence);
      deleteFBO(curl);
      if (pressure) { deleteFBO(pressure.read); deleteFBO(pressure.write); }
      dye        = createDoubleFBO(dyeRes.width, dyeRes.height, rgba.internalFormat, rgba.format, texType, filtering);
      velocity   = createDoubleFBO(simRes.width, simRes.height, rg.internalFormat,   rg.format,   texType, filtering);
      divergence = createFBO      (simRes.width, simRes.height, r.internalFormat,    r.format,    texType, gl.NEAREST);
      curl       = createFBO      (simRes.width, simRes.height, r.internalFormat,    r.format,    texType, gl.NEAREST);
      pressure   = createDoubleFBO(simRes.width, simRes.height, r.internalFormat,    r.format,    texType, gl.NEAREST);
    }
  
    // --- Obstacle texture (alpha mask uploaded each frame) ----------
    function ensureObstacleTexture () {
      if (obstacleTexture) return;
      obstacleTexture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, obstacleTexture);
      // The solver still thresholds alpha for collision, but a filtered
      // mask keeps the 8 px cells from appearing as square cutouts.
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      // 1x1 transparent default — no obstacles until setObstacleAlpha runs.
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
      obstacleWidth = 1; obstacleHeight = 1;
    }

    // v10.87 — WebGL-native obstacle painter. Replaces the
    // canvas + texImage2D upload path that was costing 5ms/frame on
    // mobile (cross-context sync barrier). JS builds a Float32Array
    // of triangle verts in NDC and we draw them straight into the
    // obstacle texture via a framebuffer. One drawArrays, zero
    // cross-context blit, ~0ms total.
    var obstacleFB = null;
    var obstacleQuadProgram = null;
    var obstacleQuadVBO = null;
    var obstacleQuadCapacity = 0;
    var obstacleQuadAttrLoc = -1;
    var OBS_QUAD_VS = [
      'precision highp float;',
      'attribute vec2 aQuadPos;',
      'void main(){ gl_Position = vec4(aQuadPos, 0.0, 1.0); }'
    ].join('\n');
    var OBS_QUAD_FS = [
      'precision highp float;',
      'void main(){ gl_FragColor = vec4(1.0); }'  // alpha=1 = solid obstacle
    ].join('\n');

    function ensureObstacleFB (w, h) {
      ensureObstacleTexture();
      if (!obstacleFB || obstacleWidth !== w || obstacleHeight !== h) {
        gl.bindTexture(gl.TEXTURE_2D, obstacleTexture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        obstacleWidth = w; obstacleHeight = h;
        if (!obstacleFB) {
          obstacleFB = { fbo: gl.createFramebuffer(), w: 0, h: 0 };
        }
        obstacleFB.w = w; obstacleFB.h = h;
        gl.bindFramebuffer(gl.FRAMEBUFFER, obstacleFB.fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, obstacleTexture, 0);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      }
      if (!obstacleQuadProgram) {
        obstacleQuadProgram = createProgram(
          compileShader(gl.VERTEX_SHADER, OBS_QUAD_VS),
          compileShader(gl.FRAGMENT_SHADER, OBS_QUAD_FS)
        );
        obstacleQuadAttrLoc = gl.getAttribLocation(obstacleQuadProgram, 'aQuadPos');
      }
      if (!obstacleQuadVBO) obstacleQuadVBO = gl.createBuffer();
    }

    function paintObstacleQuads (verts, vertCount, w, h) {
      if (!ready) return;
      obstacleRevision++;
      ensureObstacleFB(w, h);
      obstacleSrcCanvas = obstacleFB;  // truthy = obstacle enabled
      gl.bindFramebuffer(gl.FRAMEBUFFER, obstacleFB.fbo);
      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (vertCount > 0) {
        gl.disable(gl.BLEND);
        gl.useProgram(obstacleQuadProgram);
        gl.bindBuffer(gl.ARRAY_BUFFER, obstacleQuadVBO);
        // The scratch array includes capacity for empty tiles. Upload only
        // the vertices drawn, and retain the GPU allocation between paints.
        if (verts.byteLength > obstacleQuadCapacity) {
          obstacleQuadCapacity = verts.byteLength;
          gl.bufferData(gl.ARRAY_BUFFER, obstacleQuadCapacity, gl.DYNAMIC_DRAW);
        }
        if (ext.isWebGL2)
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, verts, 0, vertCount * 2);
        else
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, verts.subarray(0, vertCount * 2));
        gl.enableVertexAttribArray(obstacleQuadAttrLoc);
        gl.vertexAttribPointer(obstacleQuadAttrLoc, 2, gl.FLOAT, false, 0, 0);
        gl.drawArrays(gl.TRIANGLES, 0, vertCount);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      // v10.88 — CRITICAL: restore the fullscreen-quad buffer + attrib
      // 0 pointer that blit() set up once at init and assumed would
      // stay bound. Without this every subsequent step()/displayPass()
      // draws from our obstacle vertex data, killing all smoke.
      if (blitQuadVBO) {
        gl.bindBuffer(gl.ARRAY_BUFFER, blitQuadVBO);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        gl.enableVertexAttribArray(0);
      }
    }
  
    // A separate immersed boundary carries the deforming gel's velocity.
    // One batched ring draw, no extra fullscreen passes or dye readbacks.
    // Velocity enforcement shares the existing vorticity/advection passes. Static walls retain their existing collision path.
    var MOVING_VS = [
      'precision highp float;',
      'attribute vec2 aPosition;',
      'attribute vec2 aVelocity;',
      'varying vec2 vVelocity;',
      'void main() { vVelocity = aVelocity; gl_Position = vec4(aPosition, 0.0, 1.0); }'
    ].join('\n');
    var MOVING_FS = [
      'precision highp float;',
      'varying vec2 vVelocity;',
      'void main() { gl_FragColor = vec4(vVelocity, 0.0, 1.0); }'
    ].join('\n');
    function bindSolidProjection(program, obstacleUnit, movingUnit) {
      uniform1f(program.uniforms.solidProjection, config.SOLID_PROJECTION || 0);
      if (!config.SOLID_PROJECTION) return;
      bindLiquidField(program.uniforms);
      uniform1i(program.uniforms.uObstacle, attachObstacle(obstacleUnit));
      uniform1f(program.uniforms.useObstacle, obstacleSrcCanvas ? 1 : 0);
      uniform1i(program.uniforms.uMoving, movingActive ? movingBoundary.attach(movingUnit) : attachObstacle(movingUnit));
      uniform1f(program.uniforms.useMoving, movingActive ? 1 : 0);
    }
    function setMovingBodies (bodies, originX, originY, domainW, domainH, dt, w, h, skipGuests) {
      if (!ready || dt <= 0) return;
      var needed = 0;
      for (var i = 0; i < bodies.length; i++) needed += bodies[i].ringN * 12;
      if (movingVerts.length < needed) movingVerts = new Float32Array(Math.max(needed, movingVerts.length * 2, 4096));
      var n = 0, verts = movingVerts;
      // Bound the AIR impulse to 1.5 velocity cells per axis per step. A
      // pointer can teleport gel farther than this grid can resolve; feeding
      // that full speed to semi-Lagrangian advection artificially compresses
      // the dye. This does not cap or alter the slime's actual motion.
      var speedLimit = Math.min(1000, 1.5 / dt);
      var limitX = speedLimit * velocity.texelSizeX, limitY = speedLimit * velocity.texelSizeY;
      for (var bi = 0; bi < bodies.length; bi++) {
        var b = bodies[bi], rn = b.ringN;
        if (rn < 3 || (skipGuests && b.guest)) continue;
        var history = movingHistory.get(b);
        var fresh = !history || history.length !== rn * 4;
        if (fresh) { history = new Float32Array(rn * 4); movingHistory.set(b, history); }
        var cx = 0, cy = 0, vx = 0, vy = 0;
        for (var j = 0; j < rn; j++) {
          var ri = b.ring[j], x = b.px[ri], y = b.py[ri], hi = j * 4;
          // Differences are in WORLD space: camera scrolling must not impart
          // momentum. Track the actual ring, including rotation and squish,
          // instead of the Verlet substep velocity or a stale body centroid.
          var dx = fresh ? 0 : (x - history[hi]) / (dt * domainW);
          var dy = fresh ? 0 : (history[hi + 1] - y) / (dt * domainH);
          dx = Math.max(-limitX, Math.min(limitX, dx));
          dy = Math.max(-limitY, Math.min(limitY, dy));
          history[hi] = x; history[hi + 1] = y;
          history[hi + 2] = dx; history[hi + 3] = dy;
          cx += x; cy += y; vx += dx; vy += dy;
        }
        cx /= rn; cy /= rn; vx /= rn; vy /= rn;
        if (!isFinite(cx + cy + vx + vy)) continue;
        for (var k = 0; k < rn; k++) {
          verts[n++] = (cx - originX) / domainW * 2 - 1;
          verts[n++] = 1 - (cy - originY) / domainH * 2;
          verts[n++] = vx; verts[n++] = vy;
          for (var edge = 0; edge < 2; edge++) {
            var p = ((k + edge) % rn) * 4;
            verts[n++] = (history[p] - originX) / domainW * 2 - 1;
            verts[n++] = 1 - (history[p + 1] - originY) / domainH * 2;
            verts[n++] = history[p + 2]; verts[n++] = history[p + 3];
          }
        }
      }
      movingActive = n > 0;
      if (!movingActive) return;
      if (!movingBoundary || movingBoundary.width !== w || movingBoundary.height !== h) {
        deleteFBO(movingBoundary);
        var rgba = ext.formatRGBA;
        movingBoundary = createFBO(w, h, rgba.internalFormat, rgba.format, ext.halfFloatTexType,
          ext.supportLinearFiltering ? gl.LINEAR : gl.NEAREST);
      }
      if (!movingProgram) {
        movingProgram = createProgram(compileShader(gl.VERTEX_SHADER, MOVING_VS), compileShader(gl.FRAGMENT_SHADER, MOVING_FS));
        movingPositionLoc = gl.getAttribLocation(movingProgram, 'aPosition');
        movingVelocityLoc = gl.getAttribLocation(movingProgram, 'aVelocity');
        movingVBO = gl.createBuffer();
      }
      gl.disable(gl.BLEND);
      gl.bindFramebuffer(gl.FRAMEBUFFER, movingBoundary.fbo);
      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(movingProgram);
      gl.bindBuffer(gl.ARRAY_BUFFER, movingVBO);
      if (movingVerts.byteLength > movingCapacity) {
        movingCapacity = movingVerts.byteLength;
        gl.bufferData(gl.ARRAY_BUFFER, movingCapacity, gl.DYNAMIC_DRAW);
      }
      if (ext.isWebGL2) gl.bufferSubData(gl.ARRAY_BUFFER, 0, verts, 0, n);
      else gl.bufferSubData(gl.ARRAY_BUFFER, 0, verts.subarray(0, n));
      var pos = movingPositionLoc, vel = movingVelocityLoc;
      gl.enableVertexAttribArray(pos); gl.enableVertexAttribArray(vel);
      gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 16, 0);
      gl.vertexAttribPointer(vel, 2, gl.FLOAT, false, 16, 8);
      gl.drawArrays(gl.TRIANGLES, 0, n / 4);
      gl.disableVertexAttribArray(pos); gl.disableVertexAttribArray(vel);
      gl.bindBuffer(gl.ARRAY_BUFFER, blitQuadVBO);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.enableVertexAttribArray(0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    // Reconstruct a continuous water field from the existing particle mirror.
    // Quadratic weights follow sub-cell motion without hard occupancy switches.
    // RGB carries velocity and air coupling, alpha is display-only coverage.
    // The compact RGBA8 upload needs no GPU readback or new fullscreen pass.
    function setLiquidField (x, y, vx, vy, count, originX, originY, domainW, domainH, restDensity, frozen, sampleAge) {
      liquidActive = false;
      liquidSampleAge = isFinite(sampleAge) ? Math.max(0,sampleAge) : 0;
      if (!ready || !count || domainW <= 0 || domainH <= 0) return;
      var w = Math.max(2, Math.min(256, Math.ceil(domainW / 5)));
      var h = Math.max(2, Math.min(192, Math.ceil(domainH / 5)));
      if (w !== liquidFieldW || h !== liquidFieldH) {
        // A resize can land on a frame with every sample offscreen. Keep
        // the texture resize pending until the next actual upload.
        liquidTextureDirty = true;
        liquidFieldW = w; liquidFieldH = h;
        liquidField = new Float32Array(w * h * 3);
        liquidPixels = new Uint8Array(w * h * 4);
      }
      liquidField.fill(0);
      var sx = w / domainW, sy = h / domainH;
      // Match the water solver's world-pixel density; resolution changes must
      // not change the volume or turn spray into a solid smoke obstacle.
      var rest = Math.max(0.001, restDensity / (sx * sy));
      var wx = liquidWeightsX, wy = liquidWeightsY;
      for (var i = 0; i < count; i++) {
        if (frozen && frozen[i]) continue;
        var px = (x[i] - originX) * sx - 0.5;
        var py = (domainH - y[i] + originY) * sy - 0.5;
        var ux = vx[i], uy = -vy[i];
        if (!isFinite(px + py + ux + uy) || px < -1 || px > w || py < -1 || py > h) continue;
        var bx = Math.floor(px - 0.5), by = Math.floor(py - 0.5);
        var fx = px - bx, fy = py - by;
        wx[0] = 0.5 * (1.5 - fx) * (1.5 - fx);
        wx[1] = 0.75 - (fx - 1) * (fx - 1);
        wx[2] = 0.5 * (fx - 0.5) * (fx - 0.5);
        wy[0] = 0.5 * (1.5 - fy) * (1.5 - fy);
        wy[1] = 0.75 - (fy - 1) * (fy - 1);
        wy[2] = 0.5 * (fy - 0.5) * (fy - 0.5);
        for (var r = 0; r < 3; r++) {
          var row = by + r;
          if (row < 0 || row >= h) continue;
          for (var c = 0; c < 3; c++) {
            var col = bx + c;
            if (col < 0 || col >= w) continue;
            var weight = wx[c] * wy[r], at = (row * w + col) * 3;
            liquidField[at] += weight;
            liquidField[at + 1] += weight * ux;
            liquidField[at + 2] += weight * uy;
          }
        }
        liquidActive = true;
      }
      if (!liquidActive) return;
      var maxSpeed = 600;
      liquidScaleX = maxSpeed / domainW; liquidScaleY = maxSpeed / domainH;
      for (var j = 0, k = 0; j < liquidField.length; j += 3, k += 4) {
        var n = liquidField[j];
        if (n === 0) {
          // Neutral flow and zero coverage. Clear pixels left by the
          // previous camera position without normalizing an empty cell.
          liquidPixels[k] = liquidPixels[k + 1] = 128;
          liquidPixels[k + 2] = liquidPixels[k + 3] = 0;
          continue;
        }
        var density = n / rest;
        var dx = n > 0.0001 ? liquidField[j + 1] / n : 0;
        var dy = n > 0.0001 ? liquidField[j + 2] / n : 0;
        liquidPixels[k] = Math.round(128 + 127 * Math.max(-1, Math.min(1, dx / maxSpeed)));
        liquidPixels[k + 1] = Math.round(128 + 127 * Math.max(-1, Math.min(1, dy / maxSpeed)));
        liquidPixels[k + 2] = Math.round(255 * Math.min(1, density * 1.6));
        var coverage = Math.max(0, Math.min(1, (density - 0.35) / 0.65));
        liquidPixels[k + 3] = Math.round(255 * coverage * coverage * (3 - 2 * coverage));
      }
      gl.activeTexture(gl.TEXTURE4);
      if (!liquidTexture) {
        liquidTexture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, liquidTexture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        liquidTextureDirty = true;
      } else gl.bindTexture(gl.TEXTURE_2D, liquidTexture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      if (liquidTextureDirty) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, liquidPixels);
        liquidTextureDirty = false;
      } else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, liquidPixels);
    }

    function bindLiquidField (uniforms) {
      uniform1f(uniforms.useLiquid, liquidActive ? 1 : 0);
      uniform1f(uniforms.liquidBarrier, config.LIQUID_BARRIER ? 1 : 0);
      uniform2f(uniforms.liquidVelocityScale, liquidScaleX, liquidScaleY);
      uniform1i(uniforms.uLiquid, 4);
      gl.activeTexture(gl.TEXTURE4);
      if (!liquidTexture) ensureObstacleTexture();
      gl.bindTexture(gl.TEXTURE_2D, liquidTexture || obstacleTexture);
    }

    // Bind the obstacle to a given texture unit. `obstacle.attach`-style
    // shim to match the FBO contract used in shader uniform setters.
    function attachObstacle (id) {
      gl.activeTexture(gl.TEXTURE0 + id);
      ensureObstacleTexture();
      gl.bindTexture(gl.TEXTURE_2D, obstacleTexture);
      return id;
    }
  
    // --- public API -------------------------------------------------
    function init (cnv, options) {
      if (ready) return true;
      canvas = cnv;
      if (options) {
        for (var k in options) if (k in config) config[k] = options[k];
      }
      var ctx = getWebGLContext(canvas);
      if (!ctx || !ctx.ext.formatRGBA) {
        console.warn('SmokeFluid: WebGL context unavailable');
        return false;
      }
      gl = ctx.gl;
      ext = ctx.ext;
  
      // Lower DYE_RESOLUTION on devices without linear filtering on
      // float textures — same heuristic Pavel used.
      if (!ext.supportLinearFiltering) {
        config.DYE_RESOLUTION = Math.min(config.DYE_RESOLUTION, 512);
      }
  
      var baseVS = compileShader(gl.VERTEX_SHADER, BASE_VS);
      var advectionFS = compileShader(gl.FRAGMENT_SHADER, ADVECTION_FS, ext.supportLinearFiltering ? null : ['MANUAL_FILTERING']);
  
      scrollProgram           = new Program(baseVS, compileShader(gl.FRAGMENT_SHADER, SCROLL_FS));
      copyProgram             = new Program(baseVS, compileShader(gl.FRAGMENT_SHADER, COPY_FS));
      clearProgram            = new Program(baseVS, compileShader(gl.FRAGMENT_SHADER, CLEAR_FS));
      splatProgram            = new Program(baseVS, compileShader(gl.FRAGMENT_SHADER, SPLAT_FS));
      merged = !!config.FEWER_PASSES && ext.isWebGL2;
      if (merged) {
        splatAddProgram       = new Program(baseVS, compileShader(gl.FRAGMENT_SHADER, SPLAT_ADD_FS));
        pressurePairProgram   = new Program(baseVS, compileShader(gl.FRAGMENT_SHADER, PRESSURE_PAIR_FS));
      }
      advectionProgram        = new Program(baseVS, advectionFS);
      divergenceProgram       = new Program(baseVS, compileShader(gl.FRAGMENT_SHADER, DIVERGENCE_FS));
      curlProgram             = new Program(baseVS, compileShader(gl.FRAGMENT_SHADER, CURL_FS));
      vorticityProgram        = new Program(baseVS, compileShader(gl.FRAGMENT_SHADER, VORTICITY_FS, merged ? ['CURL_HERE'] : null));
      pressureProgram         = new Program(baseVS, compileShader(gl.FRAGMENT_SHADER, PRESSURE_FS));
      gradientSubtractProgram = new Program(baseVS, compileShader(gl.FRAGMENT_SHADER, GRADIENT_SUBTRACT_FS));
      displayMaterial         = new Material(baseVS, DISPLAY_FS);
      var keys = [];
      if (config.SHADING) keys.push('SHADING');
      displayMaterial.setKeywords(keys);
  
      // Fullscreen quad VBO + index buffer.
      blit = (function () {
        // v10.88 — stash the fullscreen-quad VBO so paintObstacleQuads
        // (and any future helpers) can restore it after binding their
        // own buffer. Pre-v10.88 the init-once setup got silently
        // clobbered the moment paintObstacleQuads bound a different
        // ARRAY_BUFFER, killing every subsequent blit on mobile.
        blitQuadVBO = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, blitQuadVBO);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, -1, 1, 1, 1, 1, -1]), gl.STATIC_DRAW);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array([0, 1, 2, 0, 2, 3]), gl.STATIC_DRAW);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        gl.enableVertexAttribArray(0);
        return function (target, clear) {
          if (target == null) {
            gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          } else {
            gl.viewport(0, 0, target.width, target.height);
            gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
          }
          if (clear) {
            gl.clearColor(0.0, 0.0, 0.0, 0.0);
            gl.clear(gl.COLOR_BUFFER_BIT);
          }
          gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
        };
      })();
  
      initFramebuffers();
      ready = true;
      return true;
    }
  
    function isReady () { return ready; }
  
    function clear () {
      if (!ready) return;
      sliding = false; puffCount = 0;
      movingActive = false;
      liquidActive = false;
      movingHistory = new WeakMap();
      // Force-zero all fields by running the clear shader with value 0.
      gl.disable(gl.BLEND);
      clearProgram.bind();
      uniform1f(clearProgram.uniforms.value, 0.0);
      uniform1i(clearProgram.uniforms.uTexture, dye.read.attach(0));
      blit(dye.write); dye.swap();
      uniform1i(clearProgram.uniforms.uTexture, dye.read.attach(0));
      blit(dye.write); dye.swap();
      uniform1i(clearProgram.uniforms.uTexture, velocity.read.attach(0));
      blit(velocity.write); velocity.swap();
      uniform1i(clearProgram.uniforms.uTexture, velocity.read.attach(0));
      blit(velocity.write); velocity.swap();
      uniform1i(clearProgram.uniforms.uTexture, pressure.read.attach(0));
      blit(pressure.write); pressure.swap();
    }
  
    function step (dt) {
      if (!ready) return;
      if (dt <= 0) return;
      lastStepDt = dt;
      settle();
      // Reacting apparatus owns one physical momentum/scalar step. Its
      // projected faces must not be stirred or advected again by a preset.
      if (gasTransport && gasTransport.ownsMomentum) { gasTransport(dt,gasContext());return; }
      // Compile outlet variants only for an instance that requests them.
      // Ordinary smoke keeps its existing shader operations and GPU fields.
      var divProgram = divergenceProgram, pProgram = pressureProgram, gradProgram = gradientSubtractProgram;
      if (config.OPEN_RIGHT) {
        if (!openRightPrograms) {
          var outletVS = compileShader(gl.VERTEX_SHADER, BASE_VS);
          openRightPrograms = [DIVERGENCE_FS, PRESSURE_FS, GRADIENT_SUBTRACT_FS].map(function (source) {
            return new Program(outletVS, compileShader(gl.FRAGMENT_SHADER, source, ['OPEN_RIGHT']));
          });
        }
        divProgram = openRightPrograms[0]; pProgram = openRightPrograms[1]; gradProgram = openRightPrograms[2];
      }
      if (physicsTransition > 0) {
        var blend = Math.min(1, dt / physicsTransition);
        for (var key in physics) physics[key] += (physicsTarget[key] - physics[key]) * blend;
        physicsTransition = Math.max(0, physicsTransition - dt);
      }
      var useObstacle = obstacleSrcCanvas ? 1.0 : 0.0;
      var pressureDecay = config.PRESSURE;
      if (pressureDecay < 0) pressureDecay = 0;
      else if (pressureDecay > 0.99) pressureDecay = 0.99;
  
      gl.disable(gl.BLEND);
  
      if (!merged) {
        curlProgram.bind();
        uniform2f(curlProgram.uniforms.texelSize, velocity.texelSizeX, velocity.texelSizeY);
        uniform1i(curlProgram.uniforms.uVelocity, velocity.read.attach(0));
        blit(curl);
      }
  
      vorticityProgram.bind();
      bindLiquidField(vorticityProgram.uniforms);
      uniform2f(vorticityProgram.uniforms.texelSize, velocity.texelSizeX, velocity.texelSizeY);
      uniform1i(vorticityProgram.uniforms.uVelocity, velocity.read.attach(0));
      if (!merged) uniform1i(vorticityProgram.uniforms.uCurl, curl.attach(1));
      uniform1f(vorticityProgram.uniforms.useMoving, movingActive ? 1 : 0);
      uniform1i(vorticityProgram.uniforms.uMoving, movingActive ? movingBoundary.attach(2) : attachObstacle(2));
      uniform1i(vorticityProgram.uniforms.uDye, dye.read.attach(3));
      uniform3f(vorticityProgram.uniforms.materialForces, physics.BUOYANCY, physics.WEIGHT, physics.EDGE_SPIN);
      uniform1f(vorticityProgram.uniforms.viscosity, physics.VISCOSITY);
      uniform1f(vorticityProgram.uniforms.curl, config.CURL);
      uniform1f(vorticityProgram.uniforms.dt, dt);
      blit(velocity.write);
      velocity.swap();
  
      divProgram.bind();
      bindSolidProjection(divProgram, 2, 3);
      uniform2f(divProgram.uniforms.texelSize, velocity.texelSizeX, velocity.texelSizeY);
      uniform1i(divProgram.uniforms.uVelocity, velocity.read.attach(0));
      blit(divergence);
  
      // Sealed and open-ended apparatus need their own step at the walls.
      var pairs = merged && !config.SOLID_PROJECTION && !config.OPEN_RIGHT ? config.PRESSURE_ITERATIONS >> 1 : 0;
      if (pairs) {
        pressurePairProgram.bind();
        uniform2f(pressurePairProgram.uniforms.texelSize, velocity.texelSizeX, velocity.texelSizeY);
        uniform1i(pressurePairProgram.uniforms.uDivergence, divergence.attach(0));
        for (var pair = 0; pair < pairs; pair++) {
          uniform1f(pressurePairProgram.uniforms.keep, pair ? 1 : pressureDecay);
          uniform1i(pressurePairProgram.uniforms.uPressure, pressure.read.attach(1));
          blit(pressure.write);
          pressure.swap();
        }
      } else {
        clearProgram.bind();
        uniform1i(clearProgram.uniforms.uTexture, pressure.read.attach(0));
        uniform1f(clearProgram.uniforms.value, pressureDecay);
        blit(pressure.write);
        pressure.swap();
      }
  
      pProgram.bind();
      bindSolidProjection(pProgram, 2, 3);
      uniform2f(pProgram.uniforms.texelSize, velocity.texelSizeX, velocity.texelSizeY);
      uniform1i(pProgram.uniforms.uDivergence, divergence.attach(0));
      // The Jacobi passes share one sampler unit and viewport. Only the
      // ping-pong textures/framebuffers change between iterations.
      uniform1i(pProgram.uniforms.uPressure, 1);
      gl.activeTexture(gl.TEXTURE1);
      gl.viewport(0, 0, pressure.width, pressure.height);
      for (var i = pairs * 2; i < config.PRESSURE_ITERATIONS; i++) {
        // Red/black SOR carries a drum stroke across the long chamber while
        // the legacy path retains one Jacobi pass per iteration.
        for (var phase = 0; phase < (config.SOLID_PROJECTION ? 2 : 1); phase++) {
          if (config.SOLID_PROJECTION) uniform1f(pProgram.uniforms.solidPhase, phase);
          gl.bindTexture(gl.TEXTURE_2D, pressure.read.texture);
          gl.bindFramebuffer(gl.FRAMEBUFFER, pressure.write.fbo);
          gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
          pressure.swap();
        }
      }
  
      gradProgram.bind();
      bindSolidProjection(gradProgram, 2, 3);
      uniform2f(gradProgram.uniforms.texelSize, velocity.texelSizeX, velocity.texelSizeY);
      uniform1i(gradProgram.uniforms.uPressure, pressure.read.attach(0));
      uniform1i(gradProgram.uniforms.uVelocity, velocity.read.attach(1));
      uniform1i(gradProgram.uniforms.uObstacle, attachObstacle(2));
      uniform1f(gradProgram.uniforms.useObstacle, useObstacle);
      blit(velocity.write);
      velocity.swap();
  
      advectionProgram.bind();
      if (gasTransport) { gasTransport(dt,gasContext());advectionProgram.bind(); }
      bindLiquidField(advectionProgram.uniforms);
      uniform2f(advectionProgram.uniforms.texelSize, velocity.texelSizeX, velocity.texelSizeY);
      if (!ext.supportLinearFiltering)
        uniform2f(advectionProgram.uniforms.dyeTexelSize, velocity.texelSizeX, velocity.texelSizeY);
      var velId = velocity.read.attach(0);
      uniform1i(advectionProgram.uniforms.uVelocity, velId);
      uniform1i(advectionProgram.uniforms.uSource, velId);
      uniform1i(advectionProgram.uniforms.uObstacle, attachObstacle(2));
      uniform1f(advectionProgram.uniforms.useObstacle, useObstacle);
      uniform1f(advectionProgram.uniforms.useMoving, movingActive ? 1 : 0);
      uniform1i(advectionProgram.uniforms.uMoving, movingActive ? movingBoundary.attach(3) : attachObstacle(3));
      uniform1f(advectionProgram.uniforms.velocityPass, 1);
      uniform1f(advectionProgram.uniforms.dt, dt);
      uniform1f(advectionProgram.uniforms.cooling, physics.COOLING);
      uniform1f(advectionProgram.uniforms.waterCooling, thermalStyle.waterCooling);
      uniform1f(advectionProgram.uniforms.useWet,wetActive?1:0);
      uniform1i(advectionProgram.uniforms.uWet,5);
      gl.activeTexture(gl.TEXTURE5);gl.bindTexture(gl.TEXTURE_2D,wetTexture || obstacleTexture);
      uniform1f(advectionProgram.uniforms.dissipation, config.VELOCITY_DISSIPATION);
      // No wind on velocity pass — keeps the pressure solve clean.
      uniform1f(advectionProgram.uniforms.u_wind_x, 0.0);
      uniform1f(advectionProgram.uniforms.u_wind_above_y, 0.0);
      blit(velocity.write);
      velocity.swap();

      if (!ext.supportLinearFiltering)
        uniform2f(advectionProgram.uniforms.dyeTexelSize, dye.texelSizeX, dye.texelSizeY);
      uniform1i(advectionProgram.uniforms.uVelocity, velocity.read.attach(0));
      uniform1i(advectionProgram.uniforms.uSource, dye.read.attach(1));
      uniform1f(advectionProgram.uniforms.velocityPass, 0);
      // The obstacle stays bound on unit 2 from the velocity pass.
      uniform1f(advectionProgram.uniforms.dissipation, config.DENSITY_DISSIPATION);
      // Wind drifts dye above the surface only. u_wind_x is in UV/sec units.
      // u_wind_above_y is the UV Y threshold (uvY = 1 - syN, so above-surface
      // = large uvY values near 1.0). Passed in from the game each step() call.
      uniform1f(advectionProgram.uniforms.u_wind_x, config.wind_x || 0.0);
      uniform1f(advectionProgram.uniforms.u_wind_above_y, config.wind_above_y != null ? config.wind_above_y : 0.0);
      blit(dye.write);
      dye.swap();
    }
  
    // ---- One pass for the scroll and every puff (FEWER_PASSES) ----
    // Each puff used to copy a whole field to change a few hundred pixels,
    // several times a frame while the rig worked. Here the frame's scroll and
    // puffs wait, then settle() draws them into each field in one pass, a
    // puff adding only its own patch. Whatever reads a field settles first.
    var puffs = [], puffCount = 0, slideX = 0, slideY = 0, sliding = false;
    function puffLater (field, uvX, uvY, aspect, radius, x, y, z) {
      // Past exp(-14) a puff is under a millionth of its strength.
      var reach = Math.sqrt(14 * radius), across = reach / aspect;
      var x0 = Math.max(0, Math.floor((uvX - across) * field.width));
      var x1 = Math.min(field.width, Math.ceil((uvX + across) * field.width));
      var y0 = Math.max(0, Math.floor((uvY - reach) * field.height));
      var y1 = Math.min(field.height, Math.ceil((uvY + reach) * field.height));
      if (!(x1 > x0 && y1 > y0)) return;
      var p = puffs[puffCount] || (puffs[puffCount] = {});
      puffCount++;
      p.field = field; p.uvX = uvX; p.uvY = uvY; p.aspect = aspect; p.radius = radius; p.x = x; p.y = y; p.z = z;
      p.left = x0; p.bottom = y0; p.w = x1 - x0; p.h = y1 - y0;
    }
    function settle () {
      if (!sliding && !puffCount) return;
      settleField(dye); settleField(velocity);
      sliding = false; puffCount = 0;
    }
    function settleField (field) {
      var i, any = false;
      for (i = 0; i < puffCount && !any; i++) any = puffs[i].field === field;
      if (!sliding && !any) return;
      gl.disable(gl.BLEND);
      if (sliding) {
        scrollProgram.bind();
        uniform2f(scrollProgram.uniforms.offset, slideX, slideY);
        uniform1i(scrollProgram.uniforms.uTexture, field.read.attach(0));
        blit(field.write);
        field.swap();
      } else {
        gl.viewport(0, 0, field.width, field.height);
        gl.bindFramebuffer(gl.FRAMEBUFFER, field.read.fbo);
      }
      if (!any) return;
      splatAddProgram.bind();
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.enable(gl.SCISSOR_TEST);
      for (i = 0; i < puffCount; i++) {
        var p = puffs[i];
        if (p.field !== field) continue;
        uniform1f(splatAddProgram.uniforms.aspectRatio, p.aspect);
        uniform2f(splatAddProgram.uniforms.point, p.uvX, p.uvY);
        uniform3f(splatAddProgram.uniforms.color, p.x, p.y, p.z);
        uniform1f(splatAddProgram.uniforms.radius, p.radius);
        gl.scissor(p.left, p.bottom, p.w, p.h);
        gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
      }
      gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND);
    }

    // Inject velocity without copying the dye field through a second pass.
    // Falling water uses this to entrain the air around it.
    function splatVelocity (uvX, uvY, dx, dy, splatRadius) {
      if (!ready) return;
      var rad = splatRadius != null ? splatRadius : config.SPLAT_RADIUS;
      var aspect = canvas.width / canvas.height;
      var radius = correctRadius(rad / 100.0, aspect);
      if (merged) { puffLater(velocity, uvX, uvY, aspect, radius, dx, dy, 0); return; }
      splatProgram.bind();
      uniform1i(splatProgram.uniforms.uTarget, velocity.read.attach(0));
      uniform1f(splatProgram.uniforms.aspectRatio, aspect);
      uniform2f(splatProgram.uniforms.point, uvX, uvY);
      uniform3f(splatProgram.uniforms.color, dx, dy, 0.0);
      uniform1f(splatProgram.uniforms.heat, 0);
      uniform1f(splatProgram.uniforms.radius, radius);
      blit(velocity.write);
      velocity.swap();
    }

    // Inject density (color) and velocity at uvX,uvY in [0,1].
    function splat (uvX, uvY, dx, dy, color, splatRadius) {
      if (!ready) return;
      splatVelocity(uvX, uvY, dx, dy, splatRadius);
      // Buoyancy adds velocity only. A zero-colour dye pass copies the field.
      if (color.r === 0 && color.g === 0 && color.b === 0) return;
      var heat = physics.HEAT * Math.max(color.r, color.g, color.b);
      var aspect = canvas.width / canvas.height, radius = correctRadius((splatRadius != null ? splatRadius : config.SPLAT_RADIUS) / 100.0, aspect);
      if (merged) {
        if (heat === 0) { puffLater(dye, uvX, uvY, aspect, radius, color.r, color.g, color.b); return; }
        settle(); // Heat has a ceiling, which adding in place cannot apply.
        gl.disable(gl.BLEND);
      }
      splatProgram.bind();
      uniform1f(splatProgram.uniforms.aspectRatio, aspect);
      uniform2f(splatProgram.uniforms.point, uvX, uvY);
      uniform1f(splatProgram.uniforms.radius, radius);
      uniform1i(splatProgram.uniforms.uTarget, dye.read.attach(0));
      uniform3f(splatProgram.uniforms.color, color.r, color.g, color.b);
      uniform1f(splatProgram.uniforms.heat, heat);
      blit(dye.write);
      dye.swap();
    }
  
    function correctRadius (r, aspect) {
      if (aspect > 1) r *= aspect;
      return r;
    }
  
    // Upload alpha channel of `srcCanvas` as the obstacle mask. The
    // canvas should be at the same effective resolution as the dye field
    // — use a small offscreen canvas mirroring the visible viewport. The
    // smoke shaders treat alpha > 0.5 as solid.
    function setObstacleAlpha (srcCanvas) {
      if (!ready) return;
      obstacleRevision++;
      obstacleSrcCanvas = srcCanvas || null;
      if (!srcCanvas) return;
      ensureObstacleTexture();
      gl.bindTexture(gl.TEXTURE_2D, obstacleTexture);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      if (obstacleWidth !== srcCanvas.width || obstacleHeight !== srcCanvas.height) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, srcCanvas);
        obstacleWidth = srcCanvas.width; obstacleHeight = srcCanvas.height;
      } else {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, srcCanvas);
      }
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    }
  
    function clearObstacle () {
      obstacleRevision++;
      obstacleSrcCanvas = null;
    }

    // Shift the dye + velocity fields so the simulation stays anchored
    // in world space when the camera pans. Caller passes camera delta in
    // simulation-domain fractional units. The game convention has +y down,
    // while the dye/velocity textures use Y-up UVs (uvY = 1 - syN), so we
    // negate the Y component when feeding the shader.
    function scroll (dxCamFrac, dyCamFrac) {
      if (!ready) return;
      if (!dxCamFrac && !dyCamFrac) return;
      if (Math.abs(dxCamFrac) > 1.5 || Math.abs(dyCamFrac) > 1.5) return; // teleport — let it flash clear
      var ox = dxCamFrac;
      var oy = -dyCamFrac;
      if (merged) { settle(); sliding = true; slideX = ox; slideY = oy; return; }
      gl.disable(gl.BLEND);
      scrollProgram.bind();
      uniform2f(scrollProgram.uniforms.offset, ox, oy);
      uniform1i(scrollProgram.uniforms.uTexture, dye.read.attach(0));
      blit(dye.write);
      dye.swap();
      uniform1i(scrollProgram.uniforms.uTexture, velocity.read.attach(0));
      blit(velocity.write);
      velocity.swap();
    }
  
    // Display pass — render dye to the WebGL canvas. Split out from
    // render() so the caller can time it separately from the cross-
    // context drawImage blit. v10.81.
    function displayPass () {
      if (!ready) return;
      settle();
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.clearColor(0.0, 0.0, 0.0, 0.0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      // The full-screen quad writes every pixel, including transparent ones.
      // Blending against the cleared target adds no colour or alpha.
      gl.disable(gl.BLEND);
      displayMaterial.bind();
      uniform1f(displayMaterial.uniforms.opticalDensity, config.OPTICAL_DENSITY);
      uniform1f(displayMaterial.uniforms.opticalBrightness, config.OPTICAL_BRIGHTNESS);
      uniform1f(displayMaterial.uniforms.opticalAbsorption, config.OPTICAL_ABSORPTION);
      uniform1f(displayMaterial.uniforms.edgeSharpness, config.EDGE_SHARPNESS);
      uniform1f(displayMaterial.uniforms.heatGlow, thermalStyle.glow);
      uniform1f(displayMaterial.uniforms.useCombustion, combustionAppearance ? 1 : 0);
      uniform1i(displayMaterial.uniforms.uCombustion, combustionAppearance ? combustionAppearance.attach(6) : dye.read.attach(6));
      uniform2f(displayMaterial.uniforms.combustionTexelSize,1/(combustionAppearance?combustionAppearance.width:dye.width),1/(combustionAppearance?combustionAppearance.height:dye.height));
      bindLiquidField(displayMaterial.uniforms);
      if (displayMaterial.uniforms.texelSize)
        uniform2f(displayMaterial.uniforms.texelSize, dye.texelSizeX, dye.texelSizeY);
      uniform1i(displayMaterial.uniforms.uTexture, dye.read.attach(0));
      uniform1i(displayMaterial.uniforms.uMoving, movingActive ? movingBoundary.attach(2) : attachObstacle(2));
      uniform1f(displayMaterial.uniforms.useMoving, movingActive ? 1 : 0);
      uniform2f(displayMaterial.uniforms.movingTexelSize,
        movingActive ? movingBoundary.texelSizeX : 1, movingActive ? movingBoundary.texelSizeY : 1);
      if (displayMaterial.uniforms.uObstacle != null) {
        uniform1i(displayMaterial.uniforms.uObstacle, attachObstacle(1));
        uniform1f(displayMaterial.uniforms.useObstacle, obstacleSrcCanvas ? 1.0 : 0.0);
      }
      if (config.VIEW_MARGIN > 0) {
        // The canvas reaches past the screen so smoke can drift back in.
        var mx = Math.floor(gl.drawingBufferWidth * config.VIEW_MARGIN), my = Math.floor(gl.drawingBufferHeight * config.VIEW_MARGIN);
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(mx, my, gl.drawingBufferWidth - mx * 2, gl.drawingBufferHeight - my * 2);
        blit(null);
        gl.disable(gl.SCISSOR_TEST);
      } else blit(null);
    }

    // Opt-in current-field readback for exterior pressure traction. The legacy
    // path never calls this, allocates its target, or compiles its shader.
    function sampleFlow (domainW, domainH) {
      if (!ready || !ext.isWebGL2 || !(lastStepDt > 0)) return null;
      settle();
      if (!flowProgram) {
        flowProgram = new Program(compileShader(gl.VERTEX_SHADER, BASE_VS),
          compileShader(gl.FRAGMENT_SHADER,
            'precision highp float; precision highp sampler2D; varying vec2 vUv; uniform sampler2D uVelocity; uniform sampler2D uPressure; uniform sampler2D uDye; uniform vec3 scale; void main(){vec2 v=texture2D(uVelocity,vUv).xy*scale.xy; float p=texture2D(uPressure,vUv).x*scale.z; vec3 c=texture2D(uDye,vUv).rgb; gl_FragColor=vec4(v,p,max(c.r,max(c.g,c.b)));}'));
        flowSample = createFBO(96, 54, gl.RGBA32F, gl.RGBA, gl.FLOAT, gl.NEAREST);
        flowValues = new Float32Array(96 * 54 * 4);
      }
      gl.disable(gl.BLEND); flowProgram.bind();
      uniform1i(flowProgram.uniforms.uVelocity, velocity.read.attach(0));
      uniform1i(flowProgram.uniforms.uPressure, pressure.read.attach(1));
      uniform1i(flowProgram.uniforms.uDye, dye.read.attach(2));
      var dx = domainW / velocity.width;
      // Legacy projection omits the central gradient's 1/2. Sealed boundaries
      // use that factor, so their pressure conversion omits the legacy 2.
      uniform3f(flowProgram.uniforms.scale, dx, domainH / velocity.height,
        (config.SOLID_PROJECTION ? 1 : 2) * dx * dx / lastStepDt);
      blit(flowSample);
      gl.readPixels(0, 0, flowSample.width, flowSample.height, gl.RGBA, gl.FLOAT, flowValues);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return {width:flowSample.width,height:flowSample.height,values:flowValues,dt:lastStepDt};
    }

    // A declared rectangular heat patch adds heat only inside its marked
    // footprint. Buoyancy and advection move it after injection.
    function heatSource (bounds, heat, color, minimumAlpha) {
      if(!ready || !Number.isFinite(heat) || heat===0)return;
      settle();
      minimumAlpha=Number.isFinite(minimumAlpha)?Math.max(-1,Math.min(0,minimumAlpha)):0;
      if(!heatSourceProgram)heatSourceProgram=new Program(compileShader(gl.VERTEX_SHADER,BASE_VS),compileShader(gl.FRAGMENT_SHADER,
        'precision highp float; precision highp sampler2D; varying vec2 vUv; uniform sampler2D uDye; uniform vec2 lower; uniform vec2 upper; uniform float heat; uniform float minimumAlpha; uniform vec3 color; void main(){vec4 base=texture2D(uDye,vUv); float covered=step(lower.x,vUv.x)*step(lower.y,vUv.y)*step(vUv.x,upper.x)*step(vUv.y,upper.y); gl_FragColor=vec4(base.rgb+covered*color,clamp(base.a+covered*heat,minimumAlpha,64.0));}'));
      gl.disable(gl.BLEND);heatSourceProgram.bind();
      uniform1i(heatSourceProgram.uniforms.uDye,dye.read.attach(0));
      uniform2f(heatSourceProgram.uniforms.lower,bounds.x,bounds.y);
      uniform2f(heatSourceProgram.uniforms.upper,bounds.x+bounds.width,bounds.y+bounds.height);
      uniform1f(heatSourceProgram.uniforms.heat,heat);
      uniform1f(heatSourceProgram.uniforms.minimumAlpha,minimumAlpha);
      uniform3f(heatSourceProgram.uniforms.color,color.r,color.g,color.b);
      blit(dye.write);dye.swap();
    }

    // Read the current advected temperature, not the water particle mirror.
    // This lazy RGBA8 target supports WebGL 1 too. Sixteen sample points per
    // pressure cell approximate its area mean; RG packs a 16-bit heat value.
    function sampleTemperature (width, height, minimumKelvin) {
      if(!ready)return null;
      if(!Number.isInteger(width) || !Number.isInteger(height) || width<1 || height<1 || width*height>500000)
        throw new Error('Invalid smoke temperature sampling grid.');
      settle();
      minimumKelvin=Number.isFinite(minimumKelvin)?Math.max(193.15,Math.min(293.15,minimumKelvin)):293.15;
      var minimumHeat=(minimumKelvin-293.15)/100,heatRange=(1172.6-minimumKelvin)/100;
      if(!temperatureProgram){
        temperatureProgram=new Program(compileShader(gl.VERTEX_SHADER,BASE_VS),compileShader(gl.FRAGMENT_SHADER,
          'precision highp float; precision highp sampler2D; varying vec2 vUv; uniform sampler2D uDye; uniform vec2 cellSize; uniform vec2 heatInterval; void main(){float heat=0.0; for(int y=0;y<4;y++){for(int x=0;x<4;x++){vec2 offset=(vec2(float(x),float(y))+0.5)/4.0-0.5; heat+=texture2D(uDye,vUv+offset*cellSize).a/16.0;}} float q=floor(clamp((heat-heatInterval.x)/heatInterval.y,0.0,1.0)*65535.0+0.5); gl_FragColor=vec4(mod(q,256.0)/255.0,floor(q/256.0)/255.0,0.0,1.0);}'));
      }
      if(!temperatureSample || temperatureSample.width!==width || temperatureSample.height!==height){
        if(temperatureSample){gl.deleteTexture(temperatureSample.texture);gl.deleteFramebuffer(temperatureSample.fbo);}
        temperatureSample=createFBO(width,height,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,gl.NEAREST);
        temperatureBytes=new Uint8Array(width*height*4);temperatureValues=new Float32Array(width*height);
      }
      gl.disable(gl.BLEND);temperatureProgram.bind();
      uniform1i(temperatureProgram.uniforms.uDye,dye.read.attach(0));
      uniform2f(temperatureProgram.uniforms.cellSize,1/width,1/height);
      uniform2f(temperatureProgram.uniforms.heatInterval,minimumHeat,heatRange);
      blit(temperatureSample);
      gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,temperatureBytes);
      // Textures are Y-up; pressure-cell rows are world Y-down. The material
      // calibration is 100 kelvin per unit of actual smoke temperature alpha.
      for(var y=0;y<height;y++)for(var x=0;x<width;x++){
        var j=((height-1-y)*width+x)*4,q=temperatureBytes[j]+256*temperatureBytes[j+1];
        temperatureValues[y*width+x]=minimumKelvin+(1172.6-minimumKelvin)*q/65535;
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      return {width:width,height:height,kelvin:temperatureValues};
    }

    function getCanvas () { return canvas; }

    // Composite the GL canvas into a 2D context. Caller passes the
    // destination rect in the 2D ctx's current transform space.
    function render (ctx2d, dx, dy, dw, dh, sx, sy, sw, sh) {
      if (!ready) return;
      displayPass();
      // Now blit the GL canvas into the 2D context.
      if (ctx2d) {
        if (sx != null && sy != null && sw != null && sh != null) {
          ctx2d.drawImage(canvas, sx, sy, sw, sh, dx, dy, dw, dh);
        } else {
          ctx2d.drawImage(canvas, dx, dy, dw, dh);
        }
      }
    }
  
    function resize (w, h, force) {
      if (!ready) return;
      if (canvas.width === w && canvas.height === h && !force) return;
      canvas.width = w;
      canvas.height = h;
      initFramebuffers();
      movingActive = false;
      liquidActive = false;
      movingHistory = new WeakMap();
    }
  
    // expose
    return {
      init: init,
      step: step,
      splat: splat,
      splatVelocity: splatVelocity,
      clear: clear,
      scroll: scroll,
      render: render,
      displayPass: displayPass,    // v10.81 — for split timing
      getCanvas: getCanvas,        // v10.81 — for direct drawImage with own timing
      resize: resize,
      setObstacleAlpha: setObstacleAlpha,
      paintObstacleQuads: paintObstacleQuads,  // v10.87 — WebGL-native obstacle paint
      setMovingBodies: setMovingBodies,
      sampleFlow: sampleFlow,
      setGasTransport:setGasTransport,
      setCombustionAppearance:setCombustionAppearance,
      sampleTemperature:sampleTemperature,
      heatSource:heatSource,
      setLiquidField: setLiquidField,
      clearObstacle: clearObstacle,
      isReady: isReady,
      config: config,
      setPhysics: setPhysics,
      getPhysics: getPhysics,
      setThermalStyle:setThermalStyle,
      setWetField:setWetField,
      physicsVersion: 1,
      create: createSmokeFluid,
    };
    }
    return createSmokeFluid();
  })();

  // ====== Smoke: WebGL fluid sim (Pavel Dobryakov port via SmokeFluid) ======
  // The original Stam-style grid sim above is kept intact as a fallback for
  // browsers without working WebGL. When SmokeFluid.init succeeds we route
  // through this block instead.
  //
  //   - GL canvas is held offscreen; output is blitted onto the game canvas
  //     in screen space (between terrain and rig draws).
  //   - The obstacle mask is a per-frame silhouette of solid tiles drawn
  //     with rounded carved corners — so smoke flows past the *visual*
  //     edges of dug-out tunnels, not the flat tile grid.
  //   - The sim is world-locked. Camera motion scrolls the dye/velocity
  //     fields so old smoke stays attached to the dug tunnel while new
  //     plume still emits from the rig's current exhaust position.

  var smokeFluidCanvas = null;
  var smokeFluidWidth = 0, smokeFluidHeight = 0;
  var smokeFluidObstacleCanvas = null, smokeFluidObstacleCtx = null;
  var smokeFluidObstacleW = 0, smokeFluidObstacleH = 0;
  var smokeFluidActive = false;
  var smokeFluidDisabled = false;        // set true if init fails — skip thereafter
  var smokeFluidShedPhase = 0;           // for vortex-shedding side jet at the mouth
  var smokeFluidPrevCamX = null;         // for world-lock: tracks last camera position
  var smokeFluidPrevCamY = null;
  var smokeFluidPrevScreenW = 0;
  var smokeFluidPrevScreenH = 0;
  // v23.32 — idle-skip state (gated by PERF_SMOKE_IDLE_SKIP). smokeAwakeT is a
  // countdown (s) refreshed to SMOKE_IDLE_HOLD by smokeMarkActive() at every
  // dye-splat site (the diesel emit below + the chimney emit in fragment 170).
  // While it is >0 the sim steps; once it lapses the field has fully dissipated
  // so the per-frame step + world-lock scroll are skipped until the next splat.
  // Eight seconds covers full dye dissipation at the default tuning, so a
  // real plume never freezes mid-air.
  var smokeAwakeT = 0;
  var SMOKE_IDLE_HOLD = 8.0;
  // v23.32 — obstacle dirty-flag state (gated by PERF_SMOKE_OBSTACLE_DIRTY).
  // The collision mask only changes when the camera/screen pans or the terrain/
  // jello/blasts could have. NaN/-1 sentinels force a repaint on the first frame.
  var smokeObstPrevCamX = NaN, smokeObstPrevCamY = NaN;
  var smokeObstPrevScrW = -1, smokeObstPrevScrH = -1;
  // v23.32 — reused dye-color scratch for the diesel emit splats. splat() reads
  // .r/.g/.b synchronously into a GL uniform (never retains the object), so a
  // shared object per splat role is safe and drops 3-4 allocs per emit frame.
  var smokeEmitCol = { r: 0, g: 0, b: 0 };
  var smokeEmitMouthCol = { r: 0, g: 0, b: 0 };
  var smokeEmitBloomCol = { r: 0, g: 0, b: 0 };
  var SMOKE_ZERO_COL = { r: 0, g: 0, b: 0 };   // velocity-only (no-dye) splats
  // Refresh the idle timer; called wherever dye is injected so a parked sim
  // wakes within one frame of the next emission.
  function smokeMarkActive() { smokeAwakeT = SMOKE_IDLE_HOLD; }
  function smokeInAir() { return !PERF_SMOKE_IDLE_SKIP || smokeAwakeT > 0; }
  // True when the obstacle mask must be repainted+uploaded. Advances its
  // trackers only when it returns true; the && short-circuit in updateSmoke
  // means it is not even called while asleep, so a pan made during sleep is
  // still detected (trackers stay stale) and repainted on the next wake.
  // v25.46 — smoke collides with WATER: the rendered water body rides in
  // the obstacle mask (Pass 4 in smokeFluidPaintObstacle), so the mask
  // must refresh on a cadence while water exists (water moves without any
  // of the classic dirty triggers firing). Every 8th frame ≈ 8-15 Hz:
  // one drawImage + texture upload, ~0.5 ms, amortized to ~0.06 ms/frame.
  var SMOKE_WATER_OBSTACLE = 1;      // gm smoke.WATER_OBSTACLE (0 = the old ghost-through)
  var smokeObstWaterTick = 0;
  var SMOKE_OBST_WATER_EVERY = 8;
  var smokeObstDbgSrc = 'unset';     // dev probe: water-stamp source last repaint
  var smokeObstWaterBins = null;     // continuous particle density, reused on repaint
  var smokeObstWaterVY = null;       // density-weighted falling-water velocity
  var smokeObstWaterCanvas = null, smokeObstWaterCtx = null, smokeObstWaterImage = null;
  var smokeObstWaterVersion = 0, smokeObstWaterDrawn = 0;   // pixels built, and the build the canvas holds
  var smokeObstWaterCache = null;
  var smokeObstWaterPrefix = null;
  var smokeObstWaterDirtyLeft = null, smokeObstWaterDirtyRight = null;
  function smokeObstWaterRememberPrefix(prior, start, xWords, yWords, vyWords, count) {
    // This metadata is optional. An allocation failure must not turn a
    // completed ordinary paint/cache assignment into a new paint failure.
    try {
      if (!smokeObstWaterCache || !xWords || !yWords || !vyWords) return;
      var capacity = prior && prior.xWords.length >= count ? prior.xWords.length :
        Math.max(256, count, prior ? prior.xWords.length * 2 : 0);
      var px = prior && prior.xWords.length === capacity ? prior.xWords : new Uint32Array(capacity);
      var py = prior && prior.yWords.length === capacity ? prior.yWords : new Uint32Array(capacity);
      var pv = prior && prior.vyWords.length === capacity ? prior.vyWords : new Uint32Array(capacity);
      // On capacity growth copy already certified snapshot words, then read
      // only the appended input suffix. Ordinary rebuilds start at zero.
      if (prior && start > 0) {
        if (px !== prior.xWords) px.set(prior.xWords.subarray(0, start));
        if (py !== prior.yWords) py.set(prior.yWords.subarray(0, start));
        if (pv !== prior.vyWords) pv.set(prior.vyWords.subarray(0, start));
      }
      for (var i = start; i < count; i++) {
        px[i] = xWords[i]; py[i] = yWords[i]; pv[i] = vyWords[i];
      }
      smokeObstWaterPrefix = { cache: smokeObstWaterCache, count: count,
        xWords: px, yWords: py, vyWords: pv, frozenArray: liquidFrozen,
        bins: smokeObstWaterBins, vy: smokeObstWaterVY };
    } catch (error) { smokeObstWaterPrefix = null; }
  }

  // Fast water entrains the surrounding air. The CPU mirror is binned every
  // few frames and the strongest falling cells inject velocity, not dye, into
  // the smoke field. Slow pool water remains a collision boundary.
  var SMOKE_WATER_FLOW = 1;
  var SMOKE_WATER_FLOW_EVERY = 4;
  var SMOKE_WATER_FLOW_BIN = 16;
  var SMOKE_WATER_FLOW_MIN_VY = 55;
  var SMOKE_WATER_FLOW_MIN_N = 1;
  var SMOKE_WATER_FLOW_MAX_SPLATS = 5;
  // Keep the waterfall legible without pinning the whole plume to it.
  var SMOKE_WATER_FLOW_FORCE = 0.16;
  // The falling column entrains a wider sleeve of surrounding air.
  var SMOKE_WATER_FLOW_RADIUS = 0.085;
  var smokeWaterFlowTick = 0;
  var smokeWaterFlowCount = null;
  var smokeWaterFlowVX = null;
  var smokeWaterFlowVY = null;
  var smokeWaterFlowCandidates = [];
  var smokeWaterFlowSelected = [];
  var smokeWaterFlowNext = [];
  var smokeWaterFlowSplats = 0;
  // v25.47 — dev debug handle (window.__bombs pattern): lets a headless
  // harness read the obstacle mask + the water-stamp state directly.
  var smokeObstDbgPaints = 0, smokeObstDbgFinishes = 0, smokeObstDbgStamps = 0;
  if (typeof window !== 'undefined') {
    window.__smokeObst = {
      canvas: function () { return smokeFluidObstacleCanvas; },
      info: function () {
        return {
          src: smokeObstDbgSrc,
          paints: smokeObstDbgPaints, stamps: smokeObstDbgStamps,
          smokeActive: (typeof smokeFluidActive !== 'undefined') ? !!smokeFluidActive : null,
          awakeT: (typeof smokeAwakeT !== 'undefined') ? smokeAwakeT : null,
          waterLever: SMOKE_WATER_OBSTACLE,
          waterFlow: SMOKE_WATER_FLOW,
          waterFlowSplats: smokeWaterFlowSplats,
          liquidCount: (typeof liquidCount !== 'undefined') ? liquidCount : -1,
          wgpuRenderActive: (typeof liquidWGPU !== 'undefined' && liquidWGPU) ? !!liquidWGPU.renderActive : null,
          screenW: screenW, screenH: screenH,
          marginX: smokeFluidMarginWorldX, marginY: smokeFluidMarginWorldY,
          obstW: (typeof smokeFluidObstacleW !== 'undefined') ? smokeFluidObstacleW : -1,
          obstH: (typeof smokeFluidObstacleH !== 'undefined') ? smokeFluidObstacleH : -1,
          camX: cam.x, camY: cam.y,
          terrainBuilds: smokeTerrainMaskBuilds,
          terrainBitmap: smokeTerrainMask ? [smokeTerrainMask.canvas.width, smokeTerrainMask.canvas.height] : null
        };
      }
    };
  }
  function smokeObstacleNeedsRepaint() {
    if (!PERF_SMOKE_OBSTACLE_DIRTY) return true;
    if (smokeObstPrevCamX !== cam.x || smokeObstPrevCamY !== cam.y ||
        smokeObstPrevScrW !== screenW || smokeObstPrevScrH !== screenH ||
        drilling || explosions.length || liveBombs.length ||
        (!smokeDriver.setMovingBodies && jelloBodies.length)) {
      smokeObstPrevCamX = cam.x; smokeObstPrevCamY = cam.y;
      smokeObstPrevScrW = screenW; smokeObstPrevScrH = screenH;
      return true;
    }
    if (SMOKE_WATER_OBSTACLE && liquidCount > 0 &&
        ++smokeObstWaterTick >= SMOKE_OBST_WATER_EVERY) {
      smokeObstWaterTick = 0;
      smokeObstPrevCamX = cam.x; smokeObstPrevCamY = cam.y;
      smokeObstPrevScrW = screenW; smokeObstPrevScrH = screenH;
      return true;
    }
    return false;
  }
  var SMOKE_FLUID_OVERSCAN = 0.2;        // v12.18 — cut 0.6 -> 0.2. The smoke
  // canvas is a DOM layer the browser composites every frame; at overscan 0.6
  // (2.2x viewport) it was 2693x1683 = 4.5 MP, the M1 Air's altitude-fps cost.
  // 0.2 (~1.4x domain) shrinks it hard; smoke just persists less far off-screen.
  var smokeFluidMarginWorldX = 0;
  var smokeFluidMarginWorldY = 0;
  var smokeFluidDomainWorldW = 0;
  var smokeFluidDomainWorldH = 0;
  var smokeFluidDomainCssW = 0;
  var smokeFluidDomainCssH = 0;

  // On desktop the smoke runs on the water's WebGPU device (js/smoke-wgpu.js)
  // once its programs are ready. WebGL SmokeFluid stays for phones, browsers
  // without WebGPU, and ?gpusmoke=0.
  var smokeWGPUDriving = false;          // true once the WebGPU smoke is the driver
  // The active smoke backend. Defaults to the WebGL SmokeFluid; smokeWGPU
  // takes over in smokeWGPUEnsure(). Every runtime smoke call (splat,
  // step, scroll, displayPass, obstacle, clear) routes through this so
  // the two backends are interchangeable. Assigned below the SmokeFluid
  // module, so the var initialiser sees it.
  var smokeDriver = SmokeFluid;

  // ----- Live-tunable smoke parameters (wired to the side panel) ----------
  // All numeric. Sliders in sluice.html mutate this object directly.
  var smokeTune = {
    diesel_enabled: true,
    thruster_enabled: false,
    // Diesel exhaust (the main plume)
    diesel_rate_active: 0.05,
    diesel_rate_moving: 0.085,
    diesel_rate_idle: 0,
    diesel_rad_active: 0.105,
    diesel_rad_moving: 0.165,
    diesel_rad_idle: 0.215,
    diesel_velY_active: 2.75,
    diesel_velY_idle: 0.5,
    diesel_shed_amp: 1.31,
    diesel_shed_freq: 10.8,
    diesel_dir_force: 1.57,
    diesel_vx_coupling: 0.0375,
    diesel_color_r: 0.14,
    diesel_color_g: 0.13,
    diesel_color_b: 0.11,
    diesel_color_jitter: 0,
    diesel_motion_scale: 0.34,
    diesel_rise_cap: 1.36,
    diesel_source_lift: 1.4,
    diesel_source_radius: 0.014,
    diesel_bloom_lift: 3.6,
    diesel_bloom_radius: 0.078,
    diesel_bloom_amount: 0.82,
    // Global force biases (applied at every diesel splat)
    wind_x: 0,
    wind_y: 3.35,
    // Pulse: rate *= 1 - depth + depth*sin(t*2π*pulse_rate)
    pulse_rate: 0.0,               // Hz (0 = off)
    pulse_depth: 0.0,              // 0..1 modulation
    // Buoyancy: extra wide-radius upward velocity splatted at the exhaust
    buoyancy_strength: 0.35,
    buoyancy_radius: 0.1,
    // Sim physics (live — read by SmokeFluid.step each frame)
    sim_time_scale: 0.22,
    // v11.60 — dye dissipation. 0.15 (orig) let smoke linger ~20s and
    // fill the screen; 0.6 (v11.59) was still too persistent. At 1.5 a
    // smoke puff loses half its density in ~2s, so plumes thin out and
    // fade as they spread instead of stacking up.
    sim_density_dissipation: 1.5,
    sim_velocity_dissipation: 0.03,
    sim_curl: 28.5,
    sim_pressure: 0.24,
    sim_pressure_iters: 17,
    sim_splat_radius: 0.255,
    // Behavior toggles
    world_lock: true,
    enabled: true,
  };
  window.smokeTune = smokeTune;

  // ----- Heavy yellow smoke (pause > Options > World, SluiceOptions.heavySmoke) -----
  // Read live every frame, so it switches on and off without a reload. Every
  // dye splat (exhaust, chimney, bombs, the rocket plume) is recoloured and
  // widened in one place, a wrapper on the active driver's splat(); velocity
  // only splats carry no dye and pass through untouched. The display alpha is
  // max(r, g, b), so this balance reads yellow at any density. While it is on,
  // the diesel keeps pouring when the rig is parked and the dye barely fades.
  var SMOKE_HEAVY = {
    r: 1.0, g: 0.8, b: 0.08,          // dye balance per splat, scaled by the source's strongest channel
    dye_gain: 2.6,                    // per-splat dye relative to the normal source
    radius_mul: 1.9,                  // wider puffs
    rate_mul: 2.5,                    // diesel output
    idle_rate: 0.05,                  // diesel output while parked (normally 0)
    density_dissipation: 0.1,         // normal 1.5 halves the dye in about 2 s
    velocity_dissipation: 0.015,
    curl: 36,
    splat_radius: 0.4
  };
  var smokeHeavyCol = { r: 0, g: 0, b: 0 };
  function smokeHeavyOn() {
    return !!(window.SluiceOptions && window.SluiceOptions.heavySmoke);
  }
  function smokeHeavyEnsureWrap() {
    var driver = smokeDriver;
    if (!driver || typeof driver.splat !== 'function' || driver.smokeHeavySplat) return;
    var plain = driver.splat;
    driver.smokeHeavySplat = plain;
    driver.splat = function (x, y, dx, dy, color, radius) {
      var k = color ? Math.max(color.r || 0, color.g || 0, color.b || 0) : 0;
      if (k > 0 && smokeHeavyOn()) {
        k *= SMOKE_HEAVY.dye_gain;
        smokeHeavyCol.r = k * SMOKE_HEAVY.r;
        smokeHeavyCol.g = k * SMOKE_HEAVY.g;
        smokeHeavyCol.b = k * SMOKE_HEAVY.b;
        return plain.call(driver, x, y, dx, dy, smokeHeavyCol, radius * SMOKE_HEAVY.radius_mul);
      }
      return plain.call(driver, x, y, dx, dy, color, radius);
    };
  }
  function smokeHeavyConfig(SC) {
    SC.DENSITY_DISSIPATION = Math.min(SC.DENSITY_DISSIPATION, SMOKE_HEAVY.density_dissipation);
    SC.VELOCITY_DISSIPATION = Math.min(SC.VELOCITY_DISSIPATION, SMOKE_HEAVY.velocity_dissipation);
    SC.CURL = Math.max(SC.CURL, SMOKE_HEAVY.curl);
    SC.SPLAT_RADIUS = Math.max(SC.SPLAT_RADIUS, SMOKE_HEAVY.splat_radius);
  }

  // ----- Fireplace chimney smoke tune -----
  // Independent of smokeTune so the chimney can have its own look + rise
  // rate distinct from the miner's diesel exhaust. velY uses the same
  // convention as smokeFluid splat dy — positive = up in world. The
  // miner's diesel idle has velY ≈ 0.5; values noticeably above that make
  // the chimney rise faster than miner smoke.
  //
  // CRITICAL — color values are ADDED to the dye FBO every frame in the
  // splat shader (`base + splat`). Diesel uses ~0.002 per channel per
  // splat; values above ~0.020 saturate the dye to pure white within a
  // second. Keep colors in roughly the 0.0015–0.015 range. The visible
  // "color" of smoke comes from the relative balance between R, G, B at
  // the steady-state density, NOT from absolute magnitude — both
  // "white" and "warm grey" use values in the same magnitude band.
  var fireplaceTune = {
    enabled: true,
    color_r: 0.0082, color_g: 0.0078, color_b: 0.0072,
    color_jitter: 0.0006,      // per-splat random jitter (±range, RGB)
    radius: 0.021,
    velY: 1.00,                // upward velocity per splat (>0.5 = faster than miner idle)
    sway_amp: 0.18,            // horizontal sway amplitude
    sway_freq: 0.55,           // horizontal sway frequency (Hz)
    pulse_rate: 0.9,           // rate breathing frequency
    pulse_depth: 0.35,         // 0 = constant, 1 = full on/off pulses
    bloom_enabled: true,       // secondary splat above main one
    bloom_lift: 7,             // world px above main splat
    bloom_radius: 0.030,
    bloom_amount: 0.55,        // color multiplier for the bloom
    bloom_velY: 0.70,          // bloom upward velocity
    buoyancy_enabled: true,    // wide-radius zero-color velocity splat (extra rise)
    buoyancy_strength: 0.55,   // additional upward push
    buoyancy_radius: 0.060,
  };
  window.fireplaceTune = fireplaceTune;

  // 10 preset chimney looks. The first one is the default wood-smoke style;
  // the rest bias toward stronger silhouettes without the old white-out plume.
  // applyFireplacePreset(idx) copies the named values onto fireplaceTune.
  // All color_r/g/b values are in the splat-shader-safe range (0.0015-0.015).
  var FIREPLACE_PRESETS = [
    { name: 'Hearth Column', tune: { color_r: 0.0070, color_g: 0.0065, color_b: 0.0059, radius: 0.019, velY: 1.15, sway_amp: 0.16, sway_freq: 0.62, pulse_rate: 1.20, pulse_depth: 0.38, bloom_enabled: true, bloom_lift: 6, bloom_radius: 0.026, bloom_amount: 0.58, bloom_velY: 0.82, color_jitter: 0.0007, buoyancy_strength: 0.58, buoyancy_radius: 0.052 } },
    { name: 'Ash Grey',      tune: { color_r: 0.0082, color_g: 0.0078, color_b: 0.0072, radius: 0.021, velY: 1.00, sway_amp: 0.18, sway_freq: 0.55, pulse_rate: 0.90, pulse_depth: 0.35, bloom_enabled: true, bloom_lift: 7, bloom_radius: 0.030, bloom_amount: 0.55, bloom_velY: 0.70, color_jitter: 0.0006, buoyancy_strength: 0.55, buoyancy_radius: 0.060 } },
    { name: 'Cool Draft',    tune: { color_r: 0.0082, color_g: 0.0088, color_b: 0.0096, radius: 0.018, velY: 1.65, sway_amp: 0.10, sway_freq: 0.70, pulse_rate: 1.50, pulse_depth: 0.30, bloom_enabled: true, bloom_lift: 6, bloom_radius: 0.025, bloom_amount: 0.50, bloom_velY: 1.05, color_jitter: 0.0007, buoyancy_strength: 0.85, buoyancy_radius: 0.055 } },
    { name: 'Peat Curl',     tune: { color_r: 0.0068, color_g: 0.0054, color_b: 0.0043, radius: 0.023, velY: 0.70, sway_amp: 0.32, sway_freq: 0.38, pulse_rate: 0.55, pulse_depth: 0.55, bloom_enabled: true, bloom_lift: 5, bloom_radius: 0.031, bloom_amount: 0.62, bloom_velY: 0.45, color_jitter: 0.0007, buoyancy_strength: 0.30, buoyancy_radius: 0.065 } },
    { name: 'Coal Roll',     tune: { color_r: 0.0052, color_g: 0.0050, color_b: 0.0056, radius: 0.026, velY: 0.62, sway_amp: 0.22, sway_freq: 0.45, pulse_rate: 0.75, pulse_depth: 0.60, bloom_enabled: true, bloom_lift: 6, bloom_radius: 0.034, bloom_amount: 0.58, bloom_velY: 0.38, color_jitter: 0.0006, buoyancy_strength: 0.28, buoyancy_radius: 0.060 } },
    { name: 'Cinder Pulse',  tune: { color_r: 0.0094, color_g: 0.0062, color_b: 0.0039, radius: 0.020, velY: 1.20, sway_amp: 0.16, sway_freq: 0.75, pulse_rate: 1.75, pulse_depth: 0.54, bloom_enabled: true, bloom_lift: 6, bloom_radius: 0.028, bloom_amount: 0.72, bloom_velY: 0.85, color_jitter: 0.0010, buoyancy_strength: 0.55, buoyancy_radius: 0.052 } },
    { name: 'Puff Stack',    tune: { color_r: 0.0076, color_g: 0.0071, color_b: 0.0065, radius: 0.024, velY: 1.35, sway_amp: 0.07, sway_freq: 0.42, pulse_rate: 0.48, pulse_depth: 0.88, bloom_enabled: true, bloom_lift: 7, bloom_radius: 0.032, bloom_amount: 0.45, bloom_velY: 0.92, color_jitter: 0.0004, buoyancy_strength: 0.70, buoyancy_radius: 0.068 } },
    { name: 'Iron Stove',    tune: { color_r: 0.0064, color_g: 0.0061, color_b: 0.0058, radius: 0.017, velY: 1.85, sway_amp: 0.04, sway_freq: 0.85, pulse_rate: 0.65, pulse_depth: 0.22, bloom_enabled: true, bloom_lift: 5, bloom_radius: 0.022, bloom_amount: 0.46, bloom_velY: 1.30, color_jitter: 0.0004, buoyancy_strength: 0.95, buoyancy_radius: 0.045 } },
    { name: 'Fog Bank',      tune: { color_r: 0.0090, color_g: 0.0091, color_b: 0.0096, radius: 0.025, velY: 0.95, sway_amp: 0.20, sway_freq: 0.50, pulse_rate: 0.80, pulse_depth: 0.32, bloom_enabled: true, bloom_lift: 7, bloom_radius: 0.036, bloom_amount: 0.52, bloom_velY: 0.62, color_jitter: 0.0005, buoyancy_strength: 0.65, buoyancy_radius: 0.070 } },
    { name: 'Forge Plume',   tune: { color_r: 0.0102, color_g: 0.0067, color_b: 0.0048, radius: 0.025, velY: 1.75, sway_amp: 0.25, sway_freq: 0.45, pulse_rate: 0.70, pulse_depth: 0.45, bloom_enabled: true, bloom_lift: 8, bloom_radius: 0.038, bloom_amount: 0.68, bloom_velY: 1.20, color_jitter: 0.0012, buoyancy_strength: 0.90, buoyancy_radius: 0.085 } },
  ];
  var fireplaceActivePreset = 1;

  function applyFireplacePreset(idx) {
    if (idx < 0 || idx >= FIREPLACE_PRESETS.length) return;
    var p = FIREPLACE_PRESETS[idx].tune;
    for (var k in p) {
      if (Object.prototype.hasOwnProperty.call(p, k)) fireplaceTune[k] = p[k];
    }
    fireplaceActivePreset = idx;
    if (fireplacePresetPanelEl) {
      var btns = fireplacePresetPanelEl.querySelectorAll('button');
      for (var bi = 0; bi < btns.length; bi++) {
        btns[bi].classList.toggle('active', bi === idx);
      }
    }
  }
  window.applyFireplacePreset = applyFireplacePreset;

  var fireplacePresetPanelEl = null;
  function destroyFireplacePresetPanel() {
    if (fireplacePresetPanelEl && fireplacePresetPanelEl.parentNode) {
      fireplacePresetPanelEl.parentNode.removeChild(fireplacePresetPanelEl);
    }
    fireplacePresetPanelEl = null;
  }
  function syncFireplacePresetPanel() {
    destroyFireplacePresetPanel();
  }
  window.syncFireplacePresetPanel = syncFireplacePresetPanel;

  function smokeFluidPositionDOM() {
    if (!smokeFluidCanvas) return;
    if (smokeWGPUDriving) {
      // This canvas is the view itself. The overscan is simulated but never
      // drawn, and the console strip is left out of the draw, so the browser
      // has no oversized layer or clip path to composite.
      var px = isMobile ? SMOKE_RENDER_SCALE_MOBILE : SMOKE_RENDER_SCALE_DESKTOP;
      var part = 1 / (1 + SMOKE_FLUID_OVERSCAN * 2), edge = SMOKE_FLUID_OVERSCAN * part;
      smokeWGPU.view(Math.max(64, Math.round(viewW * px)), Math.max(64, Math.round(viewH * px)),
        [edge, edge, part, part], consoleHeight() * px);
      smokeFluidCanvas.style.left = smokeFluidCanvas.style.top = '0';
      smokeFluidCanvas.style.width = viewW + 'px';
      smokeFluidCanvas.style.height = viewH + 'px';
      return;
    }
    // Smoke canvas covers the full sim domain (viewport + overscan).
    // Center it on the viewport so the parent's overflow:hidden clips
    // the margin. Pure CSS — no per-frame JS layout cost.
    var sCw = smokeFluidDomainCssW;
    var sCh = smokeFluidDomainCssH;
    var leftOff = -(sCw - viewW) / 2;
    var topOff  = -(sCh - viewH) / 2;
    smokeFluidCanvas.style.left   = leftOff + 'px';
    smokeFluidCanvas.style.top    = topOff + 'px';
    smokeFluidCanvas.style.width  = sCw + 'px';
    smokeFluidCanvas.style.height = sCh + 'px';
    // v11.42 — Smoke uses the simple inset clip too. Smoke canvas has
    // overscan, so the bottom inset must include the overscan margin
    // PLUS the desired bottom margin in canvas-local coords.
    var overscanY = (sCh - viewH) / 2;
    var overscanX = (sCw - viewW) / 2;
    // v11.72 — clip smoke out of the whole bottom-console strip. The smoke
    // canvas is a GPU layer composited ABOVE the 2D canvas (z-index 5), so
    // the toolbar painted on the 2D canvas can't occlude it; instead we
    // inset the clip to the console's top edge. consoleHeight() tracks the
    // 1-row vs folded 2-row layout and is re-read on every resize.
    var smokeBottomMargin = consoleHeight();
    smokeFluidCanvas.style.clipPath =
      'inset(' + overscanY + 'px ' + overscanX + 'px ' +
      (overscanY + smokeBottomMargin) + 'px ' + overscanX + 'px)';
    if (typeof rigExhaustPositionDOM === 'function') rigExhaustPositionDOM();
  }

  // The original smoke field passes across the rig. A chassis obstacle
  // seals the broad source away from the nozzle airflow, especially when
  // pressed against a ceiling. Slimes retain their moving fluid boundaries.
  function smokeFluidMovingBodies() { return jelloBodies; }
  // The overscan's share of the smoke canvas, less a little for rounding.
  function smokeViewMargin() { return Math.max(0, SMOKE_FLUID_OVERSCAN / (1 + SMOKE_FLUID_OVERSCAN * 2) - 0.01); }

  function smokeFluidUpdateDomain() {
    // v11.73 — one overscan for mobile + desktop so smoke framing is
    // consistent across versions (was isMobile ? 0.42 : 1.6).
    var overscan = SMOKE_FLUID_OVERSCAN;
    smokeFluidMarginWorldX = screenW * overscan;
    smokeFluidMarginWorldY = screenH * overscan;
    smokeFluidDomainWorldW = screenW + smokeFluidMarginWorldX * 2;
    smokeFluidDomainWorldH = screenH + smokeFluidMarginWorldY * 2;
    smokeFluidDomainCssW = viewW * (1 + overscan * 2);
    smokeFluidDomainCssH = viewH * (1 + overscan * 2);
  }

  // v11.58 / v11.73 — Desktop smoke resolution scales with the viewport.
  // The fluid domain is ~2.2x the viewport (v11.73 overscan 0.6), so this
  // same dye budget now lands roughly 2x more detail on-screen than it did
  // at the old 1.6 overscan. Tie the dye to the viewport's short axis,
  // capped, so on-screen smoke detail stays roughly constant. Mobile keeps
  // its small fixed budget.
  function smokeFluidScaledRes() {
    // v11.87 — coarser mobile smoke. The fluid sim has an irreducible
    // per-frame cost; dropping the velocity grid (128->96) and dye field
    // (384->256) on phones cuts the sim-step + every dye/splat pass roughly
    // in half. Smoke reads chunkier on a phone screen but holds fps.
    if (isMobile) return { sim: 96, dye: 256 };
    // v12.18 — desktop smoke cut: the full desktop sim + the 2693x1683
    // canvas was the M1 Air altitude-fps cost. Smaller grid + dye field.
    var shortAxis = Math.min(viewW, viewH);
    var dye = Math.round(shortAxis * 0.62);
    if (dye < 384) dye = 384;
    if (dye > 672) dye = 672;
    return { sim: 160, dye: dye };
  }
  // v14.14 — Stage 6: getResolution() twin. The WebGL SmokeFluid derives
  // its sim/dye grid from a scalar + the canvas aspect (short axis = the
  // scalar, long axis = scalar*aspect); the WebGPU module takes explicit
  // width/height, so mirror that math here.
  function smokeWGPUResDims(res, w, h) {
    var ar = (h > 0) ? (w / h) : 1;
    if (ar < 1) ar = 1 / ar;
    var mn = Math.round(res);
    var mx = Math.round(res * ar);
    return (w > h) ? { w: mx, h: mn } : { w: mn, h: mx };
  }
  function smokeFluidOptions(res) {
    // v11.60: SHADING is off on desktop. The shading pass differentiates the
    // bilinear-filtered dye; the gradient kinks at every dye-texel boundary
    // read as a faint grid once the viewport (so the on-screen texel size)
    // is large. Mobile keeps it: small texels, no visible grid.
    return { SIM_RESOLUTION: res.sim, DYE_RESOLUTION: res.dye, DENSITY_DISSIPATION: isMobile ? 0.2 : 0.15,
      VELOCITY_DISSIPATION: isMobile ? 0.04 : 0.03, CURL: 14, SPLAT_RADIUS: 0.18, SHADING: isMobile,
      FEWER_PASSES: isMobile, VIEW_MARGIN: isMobile ? smokeViewMargin() : 0 };
  }
  // Both smoke fields live on the water's GPU device (js/smoke-wgpu.js) and
  // share one canvas over the view. They keep the overscanned domain, grids
  // and mask of the WebGL engine; only the drawing surface is smaller.
  var smokeLayerShown = false;
  function smokeWGPUEnsure() {
    var pxScale = isMobile ? SMOKE_RENDER_SCALE_MOBILE : SMOKE_RENDER_SCALE_DESKTOP;
    var w = Math.max(64, Math.round(smokeFluidDomainCssW * pxScale));
    var h = Math.max(64, Math.round(smokeFluidDomainCssH * pxScale));
    if (smokeWGPUDriving && w === smokeFluidWidth && h === smokeFluidHeight) return true;
    var options = smokeFluidOptions(smokeFluidScaledRes());
    if (!smokeWGPUDriving) {
      if (!smokeWGPU.ambient.init({ width: w, height: h }, options)) return false;
      smokeFluidCanvas = smokeWGPU.renderCanvas;
      smokeFluidCanvas.setAttribute('aria-hidden', 'true');
      smokeFluidCanvas.style.cssText = 'position:absolute;pointer-events:none;z-index:5;display:block;';
      if (canvas && canvas.parentElement) canvas.parentElement.appendChild(smokeFluidCanvas);
      smokeFluidObstacleW = 768; smokeFluidObstacleH = 576;
      smokeFluidObstacleCanvas = document.createElement('canvas');
      smokeFluidObstacleCanvas.width = smokeFluidObstacleW;
      smokeFluidObstacleCanvas.height = smokeFluidObstacleH;
      smokeFluidObstacleCtx = smokeFluidObstacleCanvas.getContext('2d');
      smokeDriver = smokeWGPU.ambient;
      smokeWGPUDriving = smokeFluidActive = true;
    } else {
      smokeDriver.config.SIM_RESOLUTION = options.SIM_RESOLUTION;
      smokeDriver.config.DYE_RESOLUTION = options.DYE_RESOLUTION;
      smokeDriver.resize(w, h);
    }
    smokeFluidWidth = w; smokeFluidHeight = h;
    smokeFluidPositionDOM();
    return true;
  }
  // The device can only disappear on a phone without ending the session.
  // Hand both fields back to WebGL, starting from clear air.
  function smokeWGPURetire() {
    if (!smokeWGPUDriving) return;
    if (smokeFluidCanvas && smokeFluidCanvas.parentNode) smokeFluidCanvas.parentNode.removeChild(smokeFluidCanvas);
    smokeWGPUDriving = smokeFluidActive = smokeLayerShown = false;
    smokeFluidCanvas = rigExhaustCanvas = rigExhaustContext = rigExhaustFluid = null;
    smokeFluidWidth = smokeFluidHeight = 0;
    smokeDriver = SmokeFluid;
    smokeObstPrevCamX = NaN;
  }
  function smokeFluidEnsure() {
    if (smokeFluidDisabled) return false;
    if (!SmokeFluid) return false;
    smokeFluidUpdateDomain();
    // updateSmoke() waits until the WebGPU engine is ready or has failed,
    // so the choice between the engines is made once.
    if (smokeWGPU && smokeWGPU.pipelinesReady && !smokeWGPU.failed && smokeWGPUEnsure()) return true;
    if (!smokeFluidCanvas) {
      smokeFluidCanvas = document.createElement('canvas');
      var pxScale = isMobile ? SMOKE_RENDER_SCALE_MOBILE : SMOKE_RENDER_SCALE_DESKTOP;
      var w = Math.max(64, Math.round(smokeFluidDomainCssW * pxScale));
      var h = Math.max(64, Math.round(smokeFluidDomainCssH * pxScale));
      smokeFluidCanvas.width = w;
      smokeFluidCanvas.height = h;
      smokeFluidWidth = w;
      smokeFluidHeight = h;
      // v10.83 — attach smoke canvas to DOM as sibling of the main
      // canvas so the browser composites it as a GPU layer. No more
      // cross-context drawImage = no more 10ms sync barrier on mobile.
      // Parent has overflow:hidden so the overscan margin is clipped
      // naturally and the smoke only shows in the viewport.
      smokeFluidCanvas.style.cssText =
        'position:absolute;pointer-events:none;z-index:5;display:block;';
      if (canvas && canvas.parentElement) {
        canvas.parentElement.appendChild(smokeFluidCanvas);
      }
      smokeFluidPositionDOM();
      if (!SmokeFluid.init(smokeFluidCanvas, smokeFluidOptions(smokeFluidScaledRes()))) {
        smokeFluidDisabled = true;
        smokeFluidCanvas = null;
        console.warn('SmokeFluid init failed — falling back to SPH grid sim.');
        return false;
      }
      // v11.73 — obstacle mask resolution. This is the silhouette the
      // smoke physically collides with. At the old 512×384 over a 4.2×
      // domain it resolved to ~16 screen-px per cell — far too coarse
      // for the wavy dug-tile edges, so smoke crossed the visible
      // outline. Bumped to 768×576 which, with the tighter v11.73
      // domain, lands ~3× finer (~5–6 screen-px/cell) so the mask
      // tracks the carved contours. Mobile's mask is GPU-painted (no
      // texImage2D upload) so its bump to 320×240 is nearly free.
      smokeFluidObstacleW = isMobile ? 320 : 768;
      smokeFluidObstacleH = isMobile ? 240 : 576;
      smokeFluidObstacleCanvas = document.createElement('canvas');
      smokeFluidObstacleCanvas.width = smokeFluidObstacleW;
      smokeFluidObstacleCanvas.height = smokeFluidObstacleH;
      smokeFluidObstacleCtx = smokeFluidObstacleCanvas.getContext('2d');
      smokeFluidActive = true;
    }
    // Track viewport size — resize the GL canvas if it changed.
    var pxScale2 = isMobile ? SMOKE_RENDER_SCALE_MOBILE : SMOKE_RENDER_SCALE_DESKTOP;
    var nw = Math.max(64, Math.round(smokeFluidDomainCssW * pxScale2));
    var nh = Math.max(64, Math.round(smokeFluidDomainCssH * pxScale2));
    if (nw !== smokeFluidWidth || nh !== smokeFluidHeight) {
      smokeFluidWidth = nw; smokeFluidHeight = nh;
      // Re-scale dye/sim resolution to the new viewport before the
      // framebuffers are rebuilt, so fullscreen gets a finer grid.
      if (SmokeFluid.config) {
        var sres2 = smokeFluidScaledRes();
        SmokeFluid.config.SIM_RESOLUTION = sres2.sim;
        SmokeFluid.config.DYE_RESOLUTION = sres2.dye;
      }
      if (SmokeFluid.resize) SmokeFluid.resize(nw, nh);
    }
    return true;
  }

  // Map a world (px) coord to canvas UV. uvY is flipped because the GL
  // framebuffer's Y origin is at the bottom (Pavel's mouse-pointer code
  // uses the same flip).
  function smokeFluidWorldToUV(wx, wy) {
    var domainX = cam.x - smokeFluidMarginWorldX;
    var domainY = cam.y - smokeFluidMarginWorldY;
    var sxN = (wx - domainX) / smokeFluidDomainWorldW;
    var syN = (wy - domainY) / smokeFluidDomainWorldH;
    return {
      uvX: sxN,
      uvY: 1.0 - syN,
      inView: sxN > -0.05 && sxN < 1.05 && syN > -0.05 && syN < 1.05,
    };
  }


  // The canvas obstacle mask uses buildVoidContourPath, just like terrain
  // chunks, so smoke follows the same curved edges after a dig.
  // v10.87 — mobile path: paint the obstacle directly in the smoke
  // WebGL context via SmokeFluid.paintObstacleQuads(). Eliminates the
  // 5ms/frame texImage2D(canvas) cross-context upload by removing the
  // upload entirely. Walks tiles, builds a Float32Array of NDC quad
  // verts, dispatches one draw call. Trade-off: we skip the void-
  // contour subtraction (Pass 2 below) since porting Path2D fills to
  // WebGL is a big lift; smoke can no longer enter cave interiors.
  // Acceptable since most active smoke is exhaust above ground.
  var smokeObstacleQuadVerts = null;  // reusable Float32Array
  function smokeFluidPaintObstacleGL() {
    var _opg0 = performance.now();
    var domainX = cam.x - smokeFluidMarginWorldX;
    var domainY = cam.y - smokeFluidMarginWorldY;
    var domainW = smokeFluidDomainWorldW;
    var domainH = smokeFluidDomainWorldH;
    var startCol = Math.max(0, Math.floor(domainX / TILE) - 1);
    var endCol = Math.min(COLS - 1, Math.floor((domainX + domainW) / TILE) + 1);
    var startRow = Math.floor(domainY / TILE) - 1;
    var endRow = Math.floor((domainY + domainH) / TILE) + 1;
    var maxTiles = Math.max(0, (endRow - startRow + 1) * (endCol - startCol + 1));
    var needLen = Math.max(maxTiles * 12, 4096);
    if (!smokeObstacleQuadVerts || smokeObstacleQuadVerts.length < needLen) {
      smokeObstacleQuadVerts = new Float32Array(needLen);
    }
    var verts = smokeObstacleQuadVerts;
    var n = 0;
    for (var r = startRow; r <= endRow; r++) {
      for (var c = startCol; c <= endCol; c++) {
        var t = tileAt(r, c);
        if (t == null || t === 'wall') continue;
        var rects = t.bore ? drillBoreSolidRects(r, c) : null;
        var count = rects ? rects.length : 1;
        if (n + count * 12 > verts.length) {
          var more = new Float32Array(Math.max(verts.length * 2, n + count * 12));
          more.set(verts); smokeObstacleQuadVerts = verts = more;
        }
        for (var k = 0; k < count; k++) {
          var box = rects && rects[k];
          var u0 = (((box ? box.l : c * TILE) - domainX) / domainW) * 2 - 1;
          var u1 = (((box ? box.r : (c + 1) * TILE) - domainX) / domainW) * 2 - 1;
          // GL uses a Y-up framebuffer.
          var v0 = 1 - 2 * ((box ? box.t : r * TILE) - domainY) / domainH;
          var v1 = 1 - 2 * ((box ? box.b : (r + 1) * TILE) - domainY) / domainH;
          verts[n++] = u0; verts[n++] = v0;
          verts[n++] = u1; verts[n++] = v0;
          verts[n++] = u0; verts[n++] = v1;
          verts[n++] = u1; verts[n++] = v0;
          verts[n++] = u1; verts[n++] = v1;
          verts[n++] = u0; verts[n++] = v1;
        }
      }
    }
    // Live jello bodies as obstacle quads (coarse bbox — keeps smoke from
    // pouring through a gel cube on mobile; desktop fills the exact ring).
    if (!smokeDriver.setMovingBodies) for (var jb = 0; jb < jelloBodies.length; jb++) {
      var jbody = jelloBodies[jb];
      if (jbody.ringN < 3 || n + 12 > verts.length) break;
      if (jbody.guest) continue;   // v26.02: soakers never block the fog
      if (jbody.bboxR < domainX || jbody.bboxL > domainX + domainW ||
          jbody.bboxB < domainY || jbody.bboxT > domainY + domainH) continue;
      var ju0 = ((jbody.bboxL - domainX) / domainW) * 2 - 1;
      var ju1 = ((jbody.bboxR - domainX) / domainW) * 2 - 1;
      var jv0 = 1 - 2 * (jbody.bboxT - domainY) / domainH;
      var jv1 = 1 - 2 * (jbody.bboxB - domainY) / domainH;
      verts[n++] = ju0; verts[n++] = jv0;
      verts[n++] = ju1; verts[n++] = jv0;
      verts[n++] = ju0; verts[n++] = jv1;
      verts[n++] = ju1; verts[n++] = jv0;
      verts[n++] = ju1; verts[n++] = jv1;
      verts[n++] = ju0; verts[n++] = jv1;
    }
    smokeDriver.paintObstacleQuads(verts, n / 2, smokeFluidObstacleW, smokeFluidObstacleH);
    if (rigExhaustFluid && rigExhaustNeedsStep())
      rigExhaustFluid.paintObstacleQuads(verts, n / 2, smokeFluidObstacleW, smokeFluidObstacleH);
    perfMark('update.smokeObstacleGL', _opg0);
  }

  function smokeFluidPaintObstacle() {
    smokeObstDbgPaints++;
    if (!smokeFluidActive) return;
    if (isMobile && !smokeWGPUDriving) {
      smokeFluidPaintObstacleGL();
      return;
    }
    var _opd0 = performance.now();
    var oc = smokeFluidObstacleCtx;
    var ow = smokeFluidObstacleW, oh = smokeFluidObstacleH;
    var domainX = cam.x - smokeFluidMarginWorldX;
    var domainY = cam.y - smokeFluidMarginWorldY;
    var sxScale = ow / smokeFluidDomainWorldW;
    var syScale = oh / smokeFluidDomainWorldH;
    var startCol = Math.max(0, Math.floor(domainX / TILE) - 1);
    var endCol = Math.min(COLS - 1, Math.floor((domainX + smokeFluidDomainWorldW) / TILE) + 1);
    var startRow = Math.floor(domainY / TILE) - 1;
    var endRow = Math.floor((domainY + smokeFluidDomainWorldH) / TILE) + 1;

    var _terrainMaskT = performance.now();
    // The WebGPU engine draws the cached rock bitmap into its own mask. Only
    // the moments without a cached bitmap still go through this canvas.
    var rock = smokeWGPUDriving ? smokeTerrainMaskUpdate(domainX, domainY, sxScale, syScale) : null;
    if (!rock) {
      oc.setTransform(1, 0, 0, 1, 0, 0);
      oc.clearRect(0, 0, ow, oh);
    }
    if (!rock && !smokeTerrainMaskPaint(oc, domainX, domainY, sxScale, syScale)) {
      // Pass 1 — opaque coverage for every tile that has any visual material.
      // Use sub-pixel positions (no Math.floor) so the obstacle edge moves
      // continuously with the camera. If we snapped to integer pixels here,
      // the obstacle would jump in 1-pixel increments while the dye texture
      // scrolls at full sub-pixel precision — and the advection shader (which
      // zeros dye inside obstacles) would chew through smoke at the boundary
      // every frame the camera was moving.
      oc.fillStyle = '#000';
      var voidCarveTiles = [], bores = [];
      var tileW = TILE * sxScale;
      var tileH = TILE * syScale;
      for (var r = startRow; r <= endRow; r++) {
        for (var c = startCol; c <= endCol; c++) {
          var t = tileAt(r, c);
          if (t != null && t !== 'wall') {
            if (t.bore) bores.push(drillBorePath(r, c, true));
            oc.fillRect((c * TILE - domainX) * sxScale, (r * TILE - domainY) * syScale, tileW, tileH);
          } else if (t === null) {
            if (dominantVoidBackingKind(r, c)) {
              oc.fillRect((c * TILE - domainX) * sxScale, (r * TILE - domainY) * syScale, tileW, tileH);
              voidCarveTiles.push(r, c);
            }
          }
        }
      }

      // Pass 2 — carve out the cave interior using the SAME contour path the
      // visual renderer fills. One destination-out fill subtracts every cave
      // polygon at once, guaranteeing collision matches the visible boundary.
      if (voidCarveTiles.length || bores.length) {
        oc.save();
        oc.setTransform(sxScale, 0, 0, syScale, -domainX * sxScale, -domainY * syScale);
        oc.globalCompositeOperation = 'destination-out';
        oc.fillStyle = '#000';
        var voidPath = buildVoidContourPath(startRow, endRow, startCol, endCol);
        oc.fill(voidPath);
        if (startRow <= SKY_ROWS && endRow >= SKY_ROWS) {
          var oldCtx = ctx;
          ctx = oc;
          drawSurfaceVoidMouths(startCol, endCol);
          ctx = oldCtx;
        }
        for (var k = 0; k < bores.length; k++) if (bores[k]) oc.fill(bores[k]);
        oc.restore();
      }
    }
    perfMark('update.smokeTerrain', _terrainMaskT);

    // Pass 3 — live jello bodies are solid obstacles too, so the diesel smoke
    // flows AROUND a gel cube instead of straight through it. Fill each visible
    // body's boundary ring (source-over, opaque) in world space — the ring is a
    // fixed-topology polygon that deforms with the cube, so the obstacle tracks
    // the squish exactly. Cheap (one ~32-vertex fill per on-screen cube).
    if (!smokeDriver.setMovingBodies && jelloBodies.length) {
      oc.save();
      oc.setTransform(sxScale, 0, 0, syScale, -domainX * sxScale, -domainY * syScale);
      oc.fillStyle = '#000';
      var domR = domainX + smokeFluidDomainWorldW, domB = domainY + smokeFluidDomainWorldH;
      for (var jb = 0; jb < jelloBodies.length; jb++) {
        var jbody = jelloBodies[jb];
        if (jbody.ringN < 3) continue;
        // v26.02: bath guests are NOT smoke obstacles. A soaker's ring at
        // the waterline zeroed the fog dye around it, punching moving
        // holes between the steam and the water (the owner's "blocks of
        // air"). Slimes are translucent gel; the fog may drift over them.
        if (jbody.guest) continue;
        if (jbody.bboxR < domainX || jbody.bboxL > domR ||
            jbody.bboxB < domainY || jbody.bboxT > domB) continue;
        var jring = jbody.ring, jpx = jbody.px, jpy = jbody.py;
        oc.beginPath();
        oc.moveTo(jpx[jring[0]], jpy[jring[0]]);
        for (var jri = 1; jri < jbody.ringN; jri++) oc.lineTo(jpx[jring[jri]], jpy[jring[jri]]);
        oc.closePath();
        oc.fill();
      }
      oc.restore();
    }

    // The rig material shares terrain, but water enters its live coupling
    // field instead of deleting dye through the ambient smoke's water mask.
    if (!rock && rigExhaustFluid && rigExhaustNeedsStep())
      rigExhaustFluid.setObstacleAlpha(smokeFluidObstacleCanvas);

    var wetRect = null;
    // Pass 4: water still blocks smoke using the asynchronous CPU mirror.
    // Reconstruct a continuous density mask instead of switching whole 8 px
    // squares between clear, rim and solid. Those switches punched visible
    // dark blue rectangles out of smoke over the water (v26.120).
    // Never read the WebGPU water canvas here: before render it is cleared,
    // and after render it forces a GPU sync. Bath fog still hugs its surface;
    // the mobile quad path still skips water, as before.
    if (SMOKE_WATER_OBSTACLE && liquidCount > 0 &&
        !(typeof bathMode !== 'undefined' && bathMode)) {
      smokeObstDbgStamps++;
      var BIN = 4;                                     // world px per sample
      // Anchor samples to the world so camera motion cannot reshuffle them.
      // The padding includes the quadratic kernel beyond the visible domain.
      // A padded 64 px window keeps the same world samples while the camera
      // moves within it. Drawing still follows the camera at full precision.
      var windowStep = 64;
      var originX = Math.floor(domainX / windowStep) * windowStep - BIN * 2;
      var originY = Math.floor(domainY / windowStep) * windowStep - BIN * 2;
      var binsW = (Math.ceil((domainX + smokeFluidDomainWorldW) / windowStep) * windowStep - originX) / BIN + 2;
      var binsH = (Math.ceil((domainY + smokeFluidDomainWorldH) / windowStep) * windowStep - originY) / BIN + 2;
      var nBins = binsW * binsH;
      var gpu = typeof liquidWGPU !== 'undefined' && liquidWGPU;
      var canCache = gpu && gpu.simActive && typeof gpu.readbackApplyGen === 'number' &&
        typeof liquidMutationSeq === 'number';
      var cached = smokeObstWaterCache;
      var reuse = canCache && cached && cached.gpu === gpu &&
        cached.gen === gpu.readbackApplyGen && cached.seq === liquidMutationSeq &&
        cached.count === liquidCount && cached.x === liquidX && cached.y === liquidY &&
        cached.vy === liquidVY && cached.ox === originX && cached.oy === originY &&
        cached.w === binsW && cached.h === binsH && cached.flow === SMOKE_WATER_FLOW_MIN_VY;
      // Freeze/wake runs on the CPU between GPU readbacks. A wake also zeros
      // velocity, so check these flags before reusing that mirror's image.
      if (reuse) {
        for (var fi = 0; fi < liquidCount; fi++) {
          if (cached.frozen[fi] !== liquidFrozen[fi]) { reuse = false; break; }
        }
      }
      if (!reuse) {
        var priorPrefix = smokeObstWaterPrefix, prefixStart = 0;
        var prefixXWords = null, prefixYWords = null, prefixVYWords = null;
        // Clear the certificate before modifying either accumulator. A failed
        // putImageData retry must never append the same suffix twice.
        smokeObstWaterPrefix = null;
        try {
        if (canCache && liquidCount === Math.floor(liquidCount) &&
            liquidX instanceof Float32Array && liquidY instanceof Float32Array &&
            liquidVY instanceof Float32Array && liquidFrozen instanceof Uint8Array &&
            liquidX.buffer instanceof ArrayBuffer && liquidY.buffer instanceof ArrayBuffer &&
            liquidVY.buffer instanceof ArrayBuffer && liquidFrozen.buffer instanceof ArrayBuffer &&
            liquidCount <= liquidX.length && liquidCount <= liquidY.length &&
            liquidCount <= liquidVY.length && liquidCount <= liquidFrozen.length) {
          prefixXWords = new Uint32Array(liquidX.buffer, liquidX.byteOffset, liquidCount);
          prefixYWords = new Uint32Array(liquidY.buffer, liquidY.byteOffset, liquidCount);
          prefixVYWords = new Uint32Array(liquidVY.buffer, liquidVY.byteOffset, liquidCount);
          if (priorPrefix && cached && priorPrefix.cache === cached &&
              priorPrefix.count === cached.count && liquidCount > cached.count &&
              cached.gpu === gpu && cached.x === liquidX && cached.y === liquidY && cached.vy === liquidVY &&
              cached.ox === originX && cached.oy === originY && cached.w === binsW && cached.h === binsH &&
              cached.flow === SMOKE_WATER_FLOW_MIN_VY && priorPrefix.frozenArray === liquidFrozen &&
              priorPrefix.bins === smokeObstWaterBins && priorPrefix.vy === smokeObstWaterVY &&
              smokeObstWaterBins && smokeObstWaterBins.length >= nBins &&
              smokeObstWaterVY && smokeObstWaterVY.length >= nBins &&
              cached.frozen instanceof Uint8Array && cached.frozen.length === cached.count) {
            prefixStart = cached.count;
            for (var pi = 0; pi < prefixStart; pi++) {
              if (priorPrefix.xWords[pi] !== prefixXWords[pi] ||
                  priorPrefix.yWords[pi] !== prefixYWords[pi] ||
                  priorPrefix.vyWords[pi] !== prefixVYWords[pi] ||
                  cached.frozen[pi] !== liquidFrozen[pi]) { prefixStart = 0; break; }
            }
          }
        }
        } catch (error) { prefixStart = 0; prefixXWords = prefixYWords = prefixVYWords = null; }
        if (!smokeObstWaterBins || smokeObstWaterBins.length < nBins) {
          smokeObstWaterBins = new Float32Array(Math.max(nBins, 16384));
          smokeObstWaterVY = new Float32Array(smokeObstWaterBins.length);
        }
        var bins = smokeObstWaterBins;
        if (prefixStart) {
          if (!smokeObstWaterDirtyLeft || smokeObstWaterDirtyLeft.length < binsH) {
            smokeObstWaterDirtyLeft = new Int32Array(binsH);
            smokeObstWaterDirtyRight = new Int32Array(binsH);
          }
          smokeObstWaterDirtyLeft.fill(binsW, 0, binsH);
          smokeObstWaterDirtyRight.fill(0, 0, binsH);
        }
        if (!prefixStart) {
          bins.fill(0, 0, nBins);
          smokeObstWaterVY.fill(0, 0, nBins);
        }
        var domR = originX + (binsW - 1.5) * BIN;
        var domB = originY + (binsH - 1.5) * BIN;
        if (prefixStart) {
          // Inspect only the small suffix here so ordinary full deposits keep
          // their original branch-free nine-sample accumulation loop.
          for (var dirtyPoint = prefixStart; dirtyPoint < liquidCount; dirtyPoint++) {
            if (liquidFrozen[dirtyPoint]) continue;
            var dirtyX = liquidX[dirtyPoint], dirtyY = liquidY[dirtyPoint];
            if (dirtyX < originX + BIN || dirtyX >= domR || dirtyY < originY + BIN || dirtyY >= domB) continue;
            var dirtyCol = Math.floor((dirtyX - originX) / BIN - 0.5);
            var dirtyTop = Math.floor((dirtyY - originY) / BIN - 0.5);
            for (var dirtyRow = dirtyTop; dirtyRow < dirtyTop + 3; dirtyRow++) {
              if (dirtyCol < smokeObstWaterDirtyLeft[dirtyRow]) smokeObstWaterDirtyLeft[dirtyRow] = dirtyCol;
              if (dirtyCol + 3 > smokeObstWaterDirtyRight[dirtyRow]) smokeObstWaterDirtyRight[dirtyRow] = dirtyCol + 3;
            }
          }
        }
        for (var wi = prefixStart; wi < liquidCount; wi++) {
          if (liquidFrozen[wi]) continue;
          var wx = liquidX[wi], wy = liquidY[wi];
          if (wx < originX + BIN || wx >= domR || wy < originY + BIN || wy >= domB) continue;
          var gx = (wx - originX) / BIN, gy = (wy - originY) / BIN;
          var ix = Math.floor(gx - 0.5), iy = Math.floor(gy - 0.5);
          var fx = gx - ix, fy = gy - iy;
          // Quadratic B-spline weights sum to one and have continuous slopes.
          // Nine deposits per particle, with no per-particle allocations.
          var x0 = 0.5 * (1.5 - fx) * (1.5 - fx);
          var x1 = 0.75 - (fx - 1) * (fx - 1);
          var x2 = 0.5 * (fx - 0.5) * (fx - 0.5);
          for (var ky = 0; ky < 3; ky++) {
            var yw = ky === 0 ? 0.5 * (1.5 - fy) * (1.5 - fy) :
              ky === 1 ? 0.75 - (fy - 1) * (fy - 1) : 0.5 * (fy - 0.5) * (fy - 0.5);
            var bi = (iy + ky) * binsW + ix;
            var w0 = x0 * yw, w1 = x1 * yw, w2 = x2 * yw;
            bins[bi] += w0; bins[bi + 1] += w1; bins[bi + 2] += w2;
            smokeObstWaterVY[bi] += liquidVY[wi] * w0;
            smokeObstWaterVY[bi + 1] += liquidVY[wi] * w1;
            smokeObstWaterVY[bi + 2] += liquidVY[wi] * w2;
          }
        }
        if (!smokeObstWaterCanvas) {
          smokeObstWaterCanvas = document.createElement('canvas');
          smokeObstWaterCtx = smokeObstWaterCanvas.getContext('2d');
        }
        if (!smokeObstWaterImage || smokeObstWaterCanvas.width !== binsW || smokeObstWaterCanvas.height !== binsH) {
          smokeObstWaterCanvas.width = binsW; smokeObstWaterCanvas.height = binsH;
          smokeObstWaterImage = smokeObstWaterCtx.createImageData(binsW, binsH);
        }
        var rgba = smokeObstWaterImage.data;
        // Same density range as the old 10..24 particles per 8x8 bin, scaled
        // by area. Pools remain solid; the rim changes continuously. Floating
        // counts also avoid the old 255-count saturation under compression.
        // A certified prefix leaves every previous density/velocity sample
        // unchanged. Only the appended particles' nine-sample footprints can
        // change alpha; retain all other pixels, including their exact bytes.
        // Full rebuilds still visit every bin to clear old coverage.
        var alphaRows = prefixStart ? binsH : 1;
        for (var alphaRow = 0; alphaRow < alphaRows; alphaRow++) {
          var alphaStart = prefixStart ? alphaRow * binsW + smokeObstWaterDirtyLeft[alphaRow] : 0;
          var alphaEnd = prefixStart ? alphaRow * binsW + smokeObstWaterDirtyRight[alphaRow] : nBins;
          for (var bi = alphaStart; bi < alphaEnd; bi++) {
            var bn = bins[bi];
            if (bn === 0) { rgba[bi * 4 + 3] = 0; continue; }
            var coverage = Math.max(0, Math.min(1, (bn - 2.5) / 3.5));
            coverage *= coverage * (3 - 2 * coverage);
            var falling = bn > 0 ? Math.max(0, Math.min(1,
              (smokeObstWaterVY[bi] / bn - SMOKE_WATER_FLOW_MIN_VY) / 20)) : 0;
            falling *= falling * (3 - 2 * falling);
            rgba[bi * 4 + 3] = Math.round(255 * coverage * (1 - 0.6 * falling));
          }
        }
        smokeObstWaterVersion++;
        if (canCache) {
          var frozenCopy = cached && cached.frozen.length === liquidCount ? cached.frozen : new Uint8Array(liquidCount);
          for (var fi = 0; fi < liquidCount; fi++) frozenCopy[fi] = liquidFrozen[fi];
          smokeObstWaterCache = { gpu: gpu, gen: gpu.readbackApplyGen, seq: liquidMutationSeq,
            count: liquidCount, x: liquidX, y: liquidY, vy: liquidVY, frozen: frozenCopy,
            ox: originX, oy: originY, w: binsW, h: binsH, flow: SMOKE_WATER_FLOW_MIN_VY };
        } else smokeObstWaterCache = null;
        smokeObstWaterRememberPrefix(priorPrefix, prefixStart,
          prefixXWords, prefixYWords, prefixVYWords, liquidCount);
      }
      // A density sample is at a pixel's centre, hence the half-cell offset.
      var wetX = (originX - BIN * 0.5 - domainX) * sxScale, wetY = (originY - BIN * 0.5 - domainY) * syScale;
      var wetW = binsW * BIN * sxScale, wetH = binsH * BIN * syScale;
      if (rock) wetRect = [wetX / ow, wetY / oh, (wetX + wetW) / ow, (wetY + wetH) / oh];
      else {
        if (smokeObstWaterDrawn !== smokeObstWaterVersion) {
          smokeObstWaterCtx.putImageData(smokeObstWaterImage, 0, 0);
          smokeObstWaterDrawn = smokeObstWaterVersion;
        }
        oc.save();
        oc.imageSmoothingEnabled = true;
        oc.drawImage(smokeObstWaterCanvas, wetX, wetY, wetW, wetH);
        oc.restore();
      }
      smokeObstDbgSrc = 'mirror';
    }

    perfMark('update.smokeObstacleDraw', _opd0);
    var _opu0 = performance.now();
    if (rock) {
      var rockX = (rock.x - domainX) * sxScale / ow, rockY = (rock.y - domainY) * syScale / oh;
      smokeWGPU.paintMask(ow, oh, rock.canvas, rock.version,
        [rockX, rockY, rockX + rock.canvas.width / 2 / ow, rockY + rock.canvas.height / 2 / oh],
        wetRect && smokeObstWaterImage, smokeObstWaterVersion, wetRect);
      smokeWGPU.ambient.setMasked(true);
      smokeWGPU.exhaust.setMasked(true);
    } else smokeDriver.setObstacleAlpha(smokeFluidObstacleCanvas);
    perfMark('update.smokeObstacleUpload', _opu0);
  }

  // Hand the strongest downward water motion to the smoke velocity field.
  // This is deliberately sparse: five one-pass Gaussian impulses every four
  // frames are enough because the smoke solver advects and preserves them.
  function smokeWaterFlowCouple() {
    if (!SMOKE_WATER_FLOW || !smokeDriver || liquidCount <= 0) return;
    smokeWaterFlowTick++;
    if (smokeWaterFlowTick < SMOKE_WATER_FLOW_EVERY) return;
    smokeWaterFlowTick = 0;

    var BIN = SMOKE_WATER_FLOW_BIN;
    var binsW = Math.ceil(smokeFluidDomainWorldW / BIN);
    var binsH = Math.ceil(smokeFluidDomainWorldH / BIN);
    var nBins = binsW * binsH;
    if (!smokeWaterFlowCount || smokeWaterFlowCount.length < nBins) {
      var cap = Math.max(nBins, 16384);
      smokeWaterFlowCount = new Uint16Array(cap);
      smokeWaterFlowVX = new Float32Array(cap);
      smokeWaterFlowVY = new Float32Array(cap);
    }
    smokeWaterFlowCount.fill(0, 0, nBins);
    smokeWaterFlowVX.fill(0, 0, nBins);
    smokeWaterFlowVY.fill(0, 0, nBins);

    var domainX = cam.x - smokeFluidMarginWorldX;
    var domainY = cam.y - smokeFluidMarginWorldY;
    var domR = domainX + smokeFluidDomainWorldW;
    var domB = domainY + smokeFluidDomainWorldH;
    for (var i = 0; i < liquidCount; i++) {
      if (liquidFrozen[i] || liquidType[i] !== 0 || liquidVY[i] <= SMOKE_WATER_FLOW_MIN_VY) continue;
      var x = liquidX[i], y = liquidY[i];
      if (x < domainX || x >= domR || y < domainY || y >= domB) continue;
      var idx = ((y - domainY) / BIN | 0) * binsW + ((x - domainX) / BIN | 0);
      smokeWaterFlowCount[idx]++;
      smokeWaterFlowVX[idx] += liquidVX[i];
      smokeWaterFlowVY[idx] += liquidVY[i];
    }

    var candidates = smokeWaterFlowCandidates;
    candidates.length = 0;
    for (var bi = 0; bi < nBins; bi++) {
      if (smokeWaterFlowCount[bi] >= SMOKE_WATER_FLOW_MIN_N) candidates.push(bi);
    }
    // Rank by mean speed, not particle count. Then keep samples at least
    // one bin apart so the impulses cover the fall instead of flickering
    // between adjacent dense cells.
    candidates.sort(function (a, b) {
      return smokeWaterFlowVY[b] / smokeWaterFlowCount[b] -
        smokeWaterFlowVY[a] / smokeWaterFlowCount[a];
    });
    var previous = smokeWaterFlowSelected;
    var selected = smokeWaterFlowNext;
    selected.length = 0;
    // Keep prior sample positions while they still contain valid falling
    // water. This gives the force field temporal continuity instead of
    // choosing a new set of cells on every readback.
    for (var pk = 0; pk < previous.length && selected.length < SMOKE_WATER_FLOW_MAX_SPLATS; pk++) {
      var held = previous[pk];
      var heldN = smokeWaterFlowCount[held];
      if (heldN < SMOKE_WATER_FLOW_MIN_N ||
          smokeWaterFlowVY[held] / heldN <= SMOKE_WATER_FLOW_MIN_VY) continue;
      selected.push(held);
    }
    for (var ck = 0; ck < candidates.length && selected.length < SMOKE_WATER_FLOW_MAX_SPLATS; ck++) {
      var pick = candidates[ck];
      var pickX = pick % binsW, pickY = (pick / binsW) | 0;
      var nearPick = false;
      for (var sk = 0; sk < selected.length; sk++) {
        var prior = selected[sk];
        if (Math.abs(pickX - prior % binsW) <= 1 &&
            Math.abs(pickY - ((prior / binsW) | 0)) <= 1) {
          nearPick = true; break;
        }
      }
      if (!nearPick) selected.push(pick);
    }
    smokeWaterFlowSelected = selected;
    smokeWaterFlowNext = previous;

    var limit = selected.length;
    var flowSplat = smokeDriver.splatVelocity || null;
    for (var k = 0; k < limit; k++) {
      var ci = selected[k];
      var n = smokeWaterFlowCount[ci];
      var bx = ci % binsW, by = (ci / binsW) | 0;
      var wx = domainX + (bx + 0.5) * BIN;
      var wy = domainY + (by + 0.5) * BIN;
      var uv = smokeFluidWorldToUV(wx, wy);
      if (!uv.inView) continue;
      var avx = smokeWaterFlowVX[ci] / n;
      var avy = smokeWaterFlowVY[ci] / n;
      var fx = Math.max(-65, Math.min(65, avx * SMOKE_WATER_FLOW_FORCE));
      var fy = -Math.min(80, (avy - SMOKE_WATER_FLOW_MIN_VY) * SMOKE_WATER_FLOW_FORCE);
      var radius = SMOKE_WATER_FLOW_RADIUS + Math.min(0.018, n * 0.0012);
      if (flowSplat) flowSplat.call(smokeDriver, uv.uvX, uv.uvY, fx, fy, radius);
      else smokeDriver.splat(uv.uvX, uv.uvY, fx, fy, SMOKE_ZERO_COL, radius);
      smokeWaterFlowSplats++;
    }
  }

  // Wind belongs to the world, not an exhaust recipe or its emission switch.
  // Refresh it for every active field, including a plume fading after equip,
  // and move the surface cutoff with the camera so cave smoke stays sheltered.
  function smokeFluidApplyWind(driver, timeScale) {
    if (!driver || !driver.config) return;
    // Dye is advected in normalized coordinates using simulation time.
    driver.config.wind_x = p4WindSpeed() / (Math.max(1,smokeFluidDomainWorldW) * (timeScale || 1));
    var originY = cam.y - smokeFluidMarginWorldY;
    var surfaceY = (SKY_ROWS * TILE - originY) / Math.max(1, smokeFluidDomainWorldH);
    driver.config.wind_above_y = Math.max(0, Math.min(1, 1 - surfaceY));
  }

  // The long-standing plume was tuned in a 30-tile-wide view. Preserve
  // its broad Gaussian footprint in world space when the camera zooms.
  var SMOKE_CLASSIC_DOMAIN_W = 1344, SMOKE_CLASSIC_DOMAIN_H = 960;
  function smokeClassicRadius(radius) {
    return radius * SMOKE_CLASSIC_DOMAIN_W * SMOKE_CLASSIC_DOMAIN_H /
      (smokeFluidDomainWorldH * smokeFluidDomainWorldH) /
      Math.max(1, smokeFluidWidth / smokeFluidHeight);
  }

  // Splat dye + velocity at the rig's exhaust mouth. Rates are per-frame;
  // emitDt scales them so a long frame doesn't dump a huge pulse all at once.
  function smokeFluidEmit(dt) {
    if (!smokeFluidActive) return;
    if (gameOver || gameWon) return;
    if (!smokeTune.enabled) return;
    var emitDt = Math.min(dt, 0.05);
    var motionScale = Math.max(0.02, smokeTuneNum(smokeTune.diesel_motion_scale, 1));
    smokeFluidShedPhase += emitDt * (smokeTune.diesel_shed_freq + Math.abs(player.vx) * 0.04) * motionScale;

    // Live-mirror sim params into the driver's config so step() picks them up.
    var SC = smokeDriver && smokeDriver.config;
    if (SC) {
      var pressure = smokeTune.sim_pressure;
      if (pressure < 0) pressure = 0;
      else if (pressure > 0.99) pressure = 0.99;
      SC.DENSITY_DISSIPATION = smokeTune.sim_density_dissipation;
      SC.VELOCITY_DISSIPATION = smokeTune.sim_velocity_dissipation;
      SC.CURL = smokeTune.sim_curl;
      SC.PRESSURE = pressure;
      // v11.87 — fewer pressure-solve passes on mobile. The Jacobi solve is
      // the bulk of the sim-step cost; 13 vs 17 trims it ~25%. On the coarse
      // mobile grid the small loss of incompressibility isn't visible.
      SC.PRESSURE_ITERATIONS = (isMobile
        ? Math.min(13, smokeTune.sim_pressure_iters)
        : smokeTune.sim_pressure_iters) | 0;
      SC.SPLAT_RADIUS = smokeTune.sim_splat_radius;
    }
    var heavy = smokeHeavyOn();
    if (heavy) {
      smokeHeavyEnsureWrap();
      if (SC) smokeHeavyConfig(SC);
    }

    // Pulse modulation (rate breathes between (1-depth) and 1)
    var pulse = 1.0;
    if (smokeTune.pulse_rate > 0 && smokeTune.pulse_depth > 0) {
      var t = performance.now() * 0.001;
      pulse = 1 - smokeTune.pulse_depth + smokeTune.pulse_depth * (0.5 + 0.5 * Math.sin(t * 2 * Math.PI * smokeTune.pulse_rate));
    }

    // ----- Diesel exhaust (top-rear of the rig, mirrored by player.dir) -----
    var ex = getExhaustWorldPos();
    var euv = smokeFluidWorldToUV(ex.x, ex.y);
    var isActive = !!drilling;
    var moving = Math.abs(player.vx) > 8 || player.thrusting;
    if (!rigExhaustIsCustom() && smokeTune.diesel_enabled && euv.inView && (isActive || moving || heavy)) {
      smokeMarkActive();   // v23.32 — dye is about to be injected; keep the sim awake
      var rate = isActive ? smokeTune.diesel_rate_active
               : (moving   ? smokeTune.diesel_rate_moving
                           : smokeTune.diesel_rate_idle);
      if (heavy) rate = Math.max(rate, SMOKE_HEAVY.idle_rate) * SMOKE_HEAVY.rate_mul;
      rate *= pulse;
      // v11.58 — pace dye output off real time so a low-fps device emits
      // the same smoke-per-second as a fast one (emitDt is dt capped at
      // 0.05; ×60 → 1 at 60 fps, 2 at 30 fps).
      rate *= Math.min(3, Math.max(0.1, emitDt * 60));
      var rad = isActive ? smokeTune.diesel_rad_active
              : (moving   ? smokeTune.diesel_rad_moving
                          : smokeTune.diesel_rad_idle);
      var sourceLift = Math.max(0, smokeTuneNum(smokeTune.diesel_source_lift, isActive ? 6.8 : (moving ? 5.2 : 3.8)));
      var bloomLift = Math.max(0, smokeTuneNum(smokeTune.diesel_bloom_lift, isActive ? 8.5 : 5.0));
      var source = smokeFluidWorldToUV(ex.x - player.dir * 0.45, ex.y - sourceLift);
      var bloom = smokeFluidWorldToUV(ex.x - player.dir * (1.2 + Math.abs(player.vx) * 0.002), ex.y - sourceLift - bloomLift);
      var jr = (Math.random() - 0.5) * 2 * smokeTune.diesel_color_jitter;
      var jg = (Math.random() - 0.5) * 2 * smokeTune.diesel_color_jitter;
      var jb = (Math.random() - 0.5) * 2 * smokeTune.diesel_color_jitter;
      smokeEmitCol.r = Math.max(0, rate * (smokeTune.diesel_color_r + jr));
      smokeEmitCol.g = Math.max(0, rate * (smokeTune.diesel_color_g + jg));
      smokeEmitCol.b = Math.max(0, rate * (smokeTune.diesel_color_b + jb));
      var col = smokeEmitCol;
      var sideJ = Math.sin(smokeFluidShedPhase) * 0.8;
      var velX = sideJ * smokeTune.diesel_shed_amp
               - player.dir * smokeTune.diesel_dir_force * (isActive ? 1 : 0.4)
               - player.vx * smokeTune.diesel_vx_coupling;
      var velY = (isActive ? smokeTune.diesel_velY_active : smokeTune.diesel_velY_idle)
               + smokeTune.wind_y;
      velX *= motionScale;
      velY *= motionScale;
      var riseCap = smokeTuneNum(smokeTune.diesel_rise_cap, 999);
      if (riseCap >= 0 && velY > riseCap) velY = riseCap;
      var mouthRate = Math.max(rate * 0.55, isActive ? 0.035 : 0.014);
      smokeEmitMouthCol.r = Math.max(0, mouthRate * (smokeTune.diesel_color_r + jr));
      smokeEmitMouthCol.g = Math.max(0, mouthRate * (smokeTune.diesel_color_g + jg));
      smokeEmitMouthCol.b = Math.max(0, mouthRate * (smokeTune.diesel_color_b + jb));
      var mouthCol = smokeEmitMouthCol;
      var mouthRad = Math.max(0.001, smokeTuneNum(smokeTune.diesel_source_radius, 0.014) * 0.50);
      var sourceRad = Math.max(0.002, smokeTuneNum(smokeTune.diesel_source_radius, Math.min(0.010 + rad * 0.030, 0.022)));
      var bloomRad = Math.max(0.002, smokeTuneNum(smokeTune.diesel_bloom_radius, Math.min(0.016 + rad * 0.060, 0.044)));
      var bloomAmt = Math.max(0, smokeTuneNum(smokeTune.diesel_bloom_amount, 0.72));
      smokeDriver.splat(euv.uvX, euv.uvY, velX * 0.20, Math.max(0.035, velY), mouthCol, smokeClassicRadius(mouthRad));
      if (source.inView) {
        smokeDriver.splat(source.uvX, source.uvY, velX, velY, col, smokeClassicRadius(sourceRad));
      }
      if (bloom.inView) {
        smokeEmitBloomCol.r = col.r * bloomAmt;
        smokeEmitBloomCol.g = col.g * bloomAmt;
        smokeEmitBloomCol.b = col.b * bloomAmt;
        var bloomCol = smokeEmitBloomCol;
        smokeDriver.splat(bloom.uvX, bloom.uvY, velX * 0.55, velY * 0.50, bloomCol, smokeClassicRadius(bloomRad));
      }
      // Buoyancy: optional wide-radius upward velocity splat (no dye, just air motion).
      if (smokeTune.buoyancy_strength > 0) {
        var buoy = smokeTune.buoyancy_strength * motionScale;
        if (riseCap >= 0 && buoy > riseCap) buoy = riseCap;
        smokeDriver.splat(
          euv.uvX, euv.uvY,
          0, buoy,
          SMOKE_ZERO_COL,
          smokeClassicRadius(smokeTune.buoyancy_radius)
        );
      }
    }

  }

  // Blit the GL canvas onto the game's 2D ctx in screen-space (CSS px).
  // The world transform must be saved/restored around this call.
  function smokeFluidDraw() {
    if (!smokeFluidActive) return;
    // v10.83 — smoke renders directly to its own DOM-layered canvas;
    // browser composites it as a GPU layer on top of the main canvas.
    // No drawImage between contexts, no GPU sync barrier (was the
    // 10ms render.smokeSync killer on mobile). All we do per frame
    // is run the display shader. CSS positioning is constant unless
    // the viewport resizes; resize() updates it.
    var _ts0 = performance.now();
    if (smokeWGPUDriving) {
      // One submission carries both fields' steps and this drawing. Air that
      // has cleared is not drawn, and the empty layer leaves the page.
      if (smokeAwakeT > 0) smokeDriver.displayPass();
      smokeLayerShown = smokeWGPU.present();
    } else if (smokeInAir()) smokeDriver.displayPass();
    perfMark('render.smoke', _ts0);
  }

  function updateSmoke(dt) {
    if (!devSmokeEnabled) return;
    // v12.9 — per-subsystem gating so each part can be A/B tested alone.
    var _us1 = performance.now();
    if (!PERF_DISABLE_ROCKET) updateRocketPlume(dt);
    perfMark('update.smokeRocketPlume', _us1);
    if (PERF_DISABLE_SMOKE_FLUID) return;   // fluid sim gated separately
    // While the shared device or the smoke programs are still starting,
    // draw no smoke. Starting WebGL now would choose the engine too early.
    if (smokeWGPU && !smokeWGPU.failed && !smokeWGPU.pipelinesReady) return;
    // Prefer the GPU path (WebGPU smoke, else the WebGL SmokeFluid). Falls
    // through to the SPH grid below only if neither GPU path can run.
    if (smokeFluidEnsure()) {
      rigExhaustEnsure();
      if (dt > 0.05) dt = 0.05;
      var smokeTimeScale = Math.max(0.02, smokeTuneNum(smokeTune.sim_time_scale, 1));
      var smokeStepDt = dt * smokeTimeScale;
      var _gpuT = devMode ? performance.now() : 0;
      // World-lock: shift the dye/velocity fields by the camera delta so
      // smoke stays put in world space while the camera pans with the rig.
      // v23.32 — idle-skip. smokeRunPre reflects whether the field had live/
      // recent smoke coming into this frame. The world-lock scroll and obstacle
      // repaint are pure no-ops on a fully-dissipated field, so their GPU cost
      // is skipped while asleep; prevCam is still tracked every frame so waking
      // never feeds scroll() a huge accumulated delta. With the toggle off,
      // smokeRunPre is always true ⇒ every-frame behavior, unchanged.
      var smokeRunPre = !PERF_SMOKE_IDLE_SKIP || smokeAwakeT > 0;
      var _us2 = performance.now();
      if (smokeFluidPrevCamX === null ||
          smokeFluidPrevScreenW !== screenW || smokeFluidPrevScreenH !== screenH) {
        smokeFluidPrevCamX = cam.x;
        smokeFluidPrevCamY = cam.y;
        smokeFluidPrevScreenW = screenW;
        smokeFluidPrevScreenH = screenH;
      } else {
        var dxFrac = (cam.x - smokeFluidPrevCamX) / smokeFluidDomainWorldW;
        var dyFrac = (cam.y - smokeFluidPrevCamY) / smokeFluidDomainWorldH;
        if (smokeRunPre && smokeTune.world_lock && (dxFrac || dyFrac)) smokeDriver.scroll(dxFrac, dyFrac);
        smokeFluidPrevCamX = cam.x;
        smokeFluidPrevCamY = cam.y;
      }
      perfMark('update.smokeScroll', _us2);
      var _us3 = performance.now();
      // Repaint the collision mask only when awake AND something reshaped it.
      // && short-circuits the dirty-check while asleep, so its trackers stay
      // stale and a pan made during sleep still repaints on the next wake.
      if ((smokeRunPre || rigExhaustNeedsStep()) && smokeObstacleNeedsRepaint()) smokeFluidPaintObstacle();
      perfMark('update.smokeObstacle', _us3);
      var _us4 = performance.now();
      smokeFluidEmit(dt);
      rigExhaustUpdate(dt);
      perfMark('update.smokeEmit', _us4);
      var _usFlow = performance.now();
      if (smokeRunPre || smokeAwakeT > 0) smokeWaterFlowCouple();
      perfMark('update.smokeWaterFlow', _usFlow);
      // Count the idle timer down after emit (the diesel emit may have just
      // refreshed it this frame) and gate the expensive sim step on it.
      if (smokeAwakeT > 0) smokeAwakeT -= dt;
      var smokeRun = !PERF_SMOKE_IDLE_SKIP || smokeAwakeT > 0;
      var _us5 = performance.now();
      if (smokeRun) {
        smokeFluidApplyWind(smokeDriver, smokeTimeScale);
        if (smokeDriver.setMovingBodies) smokeDriver.setMovingBodies(smokeFluidMovingBodies(),
          cam.x - smokeFluidMarginWorldX, cam.y - smokeFluidMarginWorldY,
          smokeFluidDomainWorldW, smokeFluidDomainWorldH, smokeStepDt,
          smokeFluidObstacleW, smokeFluidObstacleH, true);
        rocketSmokeCouple(smokeDriver, dt, smokeTimeScale);
        smokeDriver.step(smokeStepDt);
      }
      perfMark('update.smokeStep', _us5);
      if (devMode && !smokeWGPUDriving) gpuProbe('smoke.update', _gpuT, smokeProbeGL());
      return;
    }
    fluidEnsure();
    if (gameOver) return;
    if (dt > 0.05) dt = 0.05;

    fluidUpdateGridOrigin();
    fluidBuildObstacles();
    rocketSmokeCouple(null, dt);
    fluidInjectSources(dt);
    fluidAddBuoyancy(dt);
    fluidApplySurfaceWind(dt);
    fluidVorticityConfinement(dt);
    fluidEnforceBoundaries();
    fluidProject();

    fluidU0.set(fluidU);
    fluidV0.set(fluidV);
    fluidAdvect(fluidU, fluidU0, fluidU0, fluidV0, dt);
    fluidAdvect(fluidV, fluidV0, fluidU0, fluidV0, dt);
    fluidEnforceBoundaries();
    fluidProject();

    fluidD0.set(fluidD);
    fluidAdvect(fluidD, fluidD0, fluidU, fluidV, dt);
    fluidS0.set(fluidS);
    fluidAdvect(fluidS, fluidS0, fluidU, fluidV, dt);
    // Reuse D0 for temperature scratch.
    fluidD0.set(fluidT);
    fluidAdvect(fluidT, fluidD0, fluidU, fluidV, dt);

    fluidDecay(dt);
  }

  function drawSmoke() {
    if (!devSmokeEnabled) return;
    if (PERF_DISABLE_SMOKE_FLUID) return;   // v12.9 — fluid sim toggle
    rigExhaustDraw();
    if (smokeFluidActive) {
      if (devMode && !smokeWGPUDriving) {
        var _gpuDrawT = performance.now();
        smokeFluidDraw();
        gpuProbe('smoke.draw', _gpuDrawT, smokeProbeGL());
      } else {
        smokeFluidDraw();
      }
      return;
    }
    if (!fluidReady) return;
    var W = FLUID_W, H = FLUID_H;
    var data = fluidImage.data;
    var any = false;
    var N = W * H;
    for (var i = 0; i < N; i++) {
      var d = fluidD[i];
      var s = fluidS[i];
      var pi = i << 2;
      if (d < 0.005 && s < 0.005) {
        data[pi + 3] = 0;
        continue;
      }
      any = true;
      var t = Math.min(1, fluidT[i]);
      // Beer-Lambert opacity: thicker fluid blocks more light.
      var alpha = 1 - Math.exp(-(d * 2.4 + s * 2.5));
      // Color: warm mid-grey for diesel (visible against both sky and
      // tunnel), bright white for steam, with a hot ember tint when T is
      // high and diesel-dominant.
      var dom = d / (d + s + 0.0001);
      // Diesel base shifts from warm dark (newborn, hot) to cool light
      // (old, cooled) — same way real exhaust looks.
      var coolMix = 1 - t;                 // 0 = freshly emitted, 1 = cold
      var dr = 60 + coolMix * 70;          // 60..130
      var dg = 56 + coolMix * 70;          // 56..126
      var db = 52 + coolMix * 72;          // 52..124
      var sr = 244, sg = 246, sb = 250;
      var r = dr * dom + sr * (1 - dom);
      var g = dg * dom + sg * (1 - dom);
      var b = db * dom + sb * (1 - dom);
      // Ember boost: only newborn hot diesel gets warm tint.
      var ember = t * dom;
      r += ember * 95;
      g += ember * 38;
      b += ember * 4;
      if (r > 255) r = 255;
      if (g > 255) g = 255;
      if (b > 255) b = 255;
      data[pi]     = r;
      data[pi + 1] = g;
      data[pi + 2] = b;
      data[pi + 3] = alpha * 255;
    }
    if (!any) return;
    fluidCtx.putImageData(fluidImage, 0, 0);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(
      fluidCanvas,
      fluidGridX, fluidGridY,
      FLUID_W * FLUID_CELL, FLUID_H * FLUID_CELL
    );
    ctx.restore();
  }


  function smokeTuneNum(v, fallback) {
    v = Number(v);
    return isFinite(v) ? v : fallback;
  }

  function clearAllSmokeVisuals() {
    rigExhaustClear();
    smokeResetPool();
    clearRocketPlume();
    smokeFluidShedPhase = 0;
    smokeFluidPrevCamX = null;
    smokeFluidPrevCamY = null;
    smokeAwakeT = 0;                       // v23.32 — fresh run starts asleep
    smokeObstPrevCamX = NaN; smokeObstPrevCamY = NaN;
    smokeObstPrevScrW = -1; smokeObstPrevScrH = -1;
    if (smokeFluidActive && smokeDriver) {
      smokeDriver.clear();
      smokeDriver.clearObstacle();
    }
  }

  function drawExhaustPipeSmokeBridge() {
    if (!devSmokeEnabled) return;
    if (rigExhaustIsCustom()) return;
    if (PERF_DISABLE_EXHAUST_BRIDGE) return;   // v12.9 — exhaust-bridge toggle
    if (!smokeTune || !smokeTune.enabled || !smokeTune.diesel_enabled) return;
    if (gameOver || gameWon) return;
    // v11.26 + v11.34 — suppress while in shop or during death/win plate.
    if (UI_NEW && (shopState !== 'closed' || gameOver || gameWon)) return;
    var ex = getExhaustWorldPos();
    if (ex.x + 10 < cam.x || ex.x - 10 > cam.x + screenW) return;
    if (ex.y + 16 < cam.y || ex.y - 18 > cam.y + screenH) return;
    var active = !!drilling;
    var moving = Math.abs(player.vx) > 8 || player.thrusting;
    if (!active && !moving) return;
    var rate = active ? smokeTune.diesel_rate_active
             : (moving ? smokeTune.diesel_rate_moving : smokeTune.diesel_rate_idle);
    if (rate <= 0) return;
    var t = performance.now() * 0.001;
    var a = Math.max(0.10, Math.min(0.58, rate * (active ? 3.0 : 4.6)));
    var h = active ? 12 : (moving ? 9 : 6);
    var lean = -player.dir * (1.0 + Math.abs(player.vx) * 0.010) + (player.y < SKY_ROWS*TILE ? surfaceWind.current * 1.5 : 0);
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    var grad = ctx.createLinearGradient(ex.x, ex.y + 1.5, ex.x + lean, ex.y - h);
    grad.addColorStop(0, 'rgba(22,20,18,' + a.toFixed(3) + ')');
    grad.addColorStop(0.42, 'rgba(72,66,58,' + (a * 0.58).toFixed(3) + ')');
    grad.addColorStop(1, 'rgba(110,106,96,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(ex.x - 1.25, ex.y + 1.2);
    ctx.bezierCurveTo(ex.x - 2.6, ex.y - h * 0.28, ex.x + lean - 2.8, ex.y - h * 0.72, ex.x + lean - 1.2, ex.y - h);
    ctx.quadraticCurveTo(ex.x + lean, ex.y - h - 1.6, ex.x + lean + 1.2, ex.y - h);
    ctx.bezierCurveTo(ex.x + lean + 2.8, ex.y - h * 0.72, ex.x + 2.6, ex.y - h * 0.28, ex.x + 1.25, ex.y + 1.2);
    ctx.closePath();
    ctx.fill();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = 'rgba(210,205,185,' + (a * (0.14 + 0.08 * Math.sin(t * 22))).toFixed(3) + ')';
    ctx.beginPath();
    ctx.ellipse(ex.x, ex.y + 0.2, 1.25, 0.42, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
