/*
 * smoke-wgpu.js: the game's smoke on the water's WebGPU device.
 *
 * SmokeFluid (190-smoke-webgl.js) is the reference. It ran the ambient smoke
 * and the purchased exhaust as two WebGL contexts, each with its own DOM
 * layer, about seventy framebuffer passes and a Canvas mask upload per frame.
 * Chrome executes WebGL, WebGPU and Canvas commands on one GPU-process
 * thread. On a Mac every switch between contexts waits there until the
 * previous context's work has been scheduled, and the mask upload tied that
 * work to the canvas drawn just before it. The thread stalled for several
 * milliseconds of a frame and the page then waited on the thread.
 *
 * This engine keeps the same grids, coefficients, order of operations and
 * boundary rules. Both fields record their work and submit it once per
 * frame, share one obstacle mask built on the GPU, and draw into one canvas
 * the size of the view. Differences that cannot be seen:
 *   - splats are summed in the pass that scrolls the field, not one pass each
 *   - curl is evaluated inside the vorticity pass
 *   - pressure is kept in 32-bit floats and takes four Jacobi steps per
 *     dispatch. Every step reads the same neighbours as a separate pass.
 *
 * The interface of a field is the part of SmokeFluid the game calls, so
 * either engine can stand behind smokeDriver and rigExhaustFluid. WebGL
 * remains the path for phones, for browsers without WebGPU and for
 * ?gpusmoke=0. tools/perf/smoke-webgpu-parity.mjs compares the two.
 */
(function () {
  'use strict';

  var MAX_SPLATS = 64;          // per field and frame; more forces an early submit
  var PRESSURE_REACH = 4;       // Jacobi steps per dispatch, and the halo they need
  var FIELD_FLOATS = 40;

  // ----- Shared by every pass that reads a field ------------------------
  var WGSL_FIELD = /* wgsl */ `
struct Field {
  velTexel : vec2f, dyeTexel : vec2f,
  scroll : vec2f, dt : f32, curl : f32,
  forces : vec3f, viscosity : f32,
  velDecay : f32, dyeDecay : f32, heatDecay : f32, pressureDecay : f32,
  wind : vec2f, useMask : f32, useMoving : f32,
  liquidScale : vec2f, useLiquid : f32, lane : f32,
  aspect : f32, velSplats : f32, dyeSplats : f32, shading : f32,
  optical : vec4f,
  view : vec4f,
  movingTexel : vec2f, spare : vec2f,
};
struct Splat { at : vec2f, radius : f32, heat : f32, add : vec3f, spare : f32 };
@group(0) @binding(0) var<uniform> F : Field;
@group(0) @binding(1) var lin : sampler;
@group(0) @binding(2) var maskTex : texture_2d<f32>;
@group(0) @binding(3) var movingTex : texture_2d<f32>;
@group(0) @binding(4) var liquidTex : texture_2d<f32>;

// Row 0 is the bottom of the view, as in the WebGL fields.
fn solidAt(uv : vec2f) -> f32 {
  let m = textureSampleLevel(maskTex, lin, uv, 0.0);
  return select(m.r, m.g, F.lane > 0.5) * F.useMask;
}
fn waterFlow(water : vec4f) -> vec2f {
  let flow = (water.rg * 255.0 - 128.0) / 127.0 * F.liquidScale / F.velTexel;
  return clamp(flow, vec2f(-1.0 / F.dt), vec2f(1.0 / F.dt));
}
`;

  // ----- Scroll with the camera and add this frame's sources ------------
  var WGSL_SEED = WGSL_FIELD + /* wgsl */ `
@group(0) @binding(5) var<storage, read> splats : array<Splat>;
@group(1) @binding(0) var src : texture_2d<f32>;
@group(1) @binding(1) var dst : texture_storage_2d<rgba16float, write>;

fn scrolled(uv : vec2f) -> vec4f {
  let at = uv + F.scroll;
  if (any(at < vec2f(0.0)) || any(at > vec2f(1.0))) { return vec4f(0.0); }
  return textureSampleLevel(src, lin, at, 0.0);
}
// Below e^-18 a source cannot change a half float of its own size.
fn falloff(uv : vec2f, s : Splat) -> f32 {
  var p = uv - s.at;
  p.x *= F.aspect;
  let q = dot(p, p) / s.radius;
  if (q > 18.0) { return 0.0; }
  return exp(-q);
}
@compute @workgroup_size(8, 8)
fn seedVelocity(@builtin(global_invocation_id) id : vec3u) {
  if (any(id.xy >= textureDimensions(dst))) { return; }
  let uv = (vec2f(id.xy) + 0.5) * F.velTexel;
  var v = scrolled(uv).xy;
  for (var i = 0u; i < u32(F.velSplats); i++) { v += falloff(uv, splats[i]) * splats[i].add.xy; }
  textureStore(dst, id.xy, vec4f(v, 0.0, 1.0));
}
@compute @workgroup_size(8, 8)
fn seedDye(@builtin(global_invocation_id) id : vec3u) {
  if (any(id.xy >= textureDimensions(dst))) { return; }
  let uv = (vec2f(id.xy) + 0.5) * F.dyeTexel;
  var c = scrolled(uv);
  for (var i = 0u; i < u32(F.dyeSplats); i++) {
    let s = splats[${MAX_SPLATS}u + i];
    let k = falloff(uv, s);
    c = vec4f(c.rgb + k * s.add, min(64.0, c.a + k * s.heat));
  }
  textureStore(dst, id.xy, c);
}
`;

  // ----- Vorticity, material forces, water and moving bodies ------------
  var WGSL_FORCES = WGSL_FIELD + /* wgsl */ `
@group(1) @binding(0) var velocity : texture_2d<f32>;
@group(1) @binding(1) var dye : texture_2d<f32>;
@group(1) @binding(2) var dst : texture_storage_2d<rgba16float, write>;

fn density(uv : vec2f) -> f32 {
  let c = textureSampleLevel(dye, lin, uv, 0.0).rgb;
  let d = max(c.r, max(c.g, c.b));
  return d / (1.0 + d);
}
// Neighbours past the edge repeat it, as the clamped curl texture did.
fn curlAt(p : vec2i, hi : vec2i) -> f32 {
  let q = clamp(p, vec2i(0), hi);
  let l = textureLoad(velocity, vec2i(max(q.x - 1, 0), q.y), 0).y;
  let r = textureLoad(velocity, vec2i(min(q.x + 1, hi.x), q.y), 0).y;
  let t = textureLoad(velocity, vec2i(q.x, min(q.y + 1, hi.y)), 0).x;
  let b = textureLoad(velocity, vec2i(q.x, max(q.y - 1, 0)), 0).x;
  return 0.5 * (r - l - t + b);
}
@compute @workgroup_size(8, 8)
fn forces(@builtin(global_invocation_id) id : vec3u) {
  let size = vec2i(textureDimensions(dst));
  let p = vec2i(id.xy);
  if (any(p >= size)) { return; }
  let hi = size - 1;
  let uv = (vec2f(p) + 0.5) * F.velTexel;
  let l = curlAt(p - vec2i(1, 0), hi);
  let r = curlAt(p + vec2i(1, 0), hi);
  let t = curlAt(p + vec2i(0, 1), hi);
  let b = curlAt(p - vec2i(0, 1), hi);
  var force = 0.5 * vec2f(abs(t) - abs(b), abs(r) - abs(l));
  force /= length(force) + 0.0001;
  force *= F.curl * curlAt(p, hi);
  force.y *= -1.0;
  var v = textureLoad(velocity, p, 0).xy;
  if (F.viscosity > 0.0) {
    let mean = (textureLoad(velocity, vec2i(max(p.x - 1, 0), p.y), 0).xy
      + textureLoad(velocity, vec2i(min(p.x + 1, hi.x), p.y), 0).xy
      + textureLoad(velocity, vec2i(p.x, min(p.y + 1, hi.y)), 0).xy
      + textureLoad(velocity, vec2i(p.x, max(p.y - 1, 0)), 0).xy) * 0.25;
    v = mix(v, mean, F.viscosity);
  }
  if (any(F.forces != vec3f(0.0))) {
    let heat = textureSampleLevel(dye, lin, uv, 0.0).a;
    force.y += F.forces.x * heat / (1.0 + abs(heat)) - F.forces.y * density(uv);
    if (F.forces.z != 0.0) {
      let dx = vec2f(F.velTexel.x, 0.0);
      let dy = vec2f(0.0, F.velTexel.y);
      let gradient = 0.5 * vec2f(density(uv + dx) - density(uv - dx), density(uv + dy) - density(uv - dy));
      force += F.forces.z * vec2f(-gradient.y, gradient.x);
    }
  }
  v = clamp(v + force * F.dt, vec2f(-1000.0), vec2f(1000.0));
  if (F.useLiquid > 0.5) {
    let water = textureSampleLevel(liquidTex, lin, uv, 0.0);
    v = mix(v, waterFlow(water), water.b * (1.0 - exp(-24.0 * F.dt)));
  }
  if (F.useMoving > 0.5) {
    let body = textureSampleLevel(movingTex, lin, uv, 0.0);
    if (body.a > 0.5) { v = body.xy / F.velTexel; }
  }
  textureStore(dst, p, vec4f(v, 0.0, 1.0));
}
`;

  var WGSL_DIVERGENCE = /* wgsl */ `
@group(0) @binding(0) var velocity : texture_2d<f32>;
@group(0) @binding(1) var<storage, read_write> divergence : array<f32>;
@compute @workgroup_size(8, 8)
fn diverge(@builtin(global_invocation_id) id : vec3u) {
  let size = vec2i(textureDimensions(velocity));
  let p = vec2i(id.xy);
  if (any(p >= size)) { return; }
  let c = textureLoad(velocity, p, 0).xy;
  var l = -c.x; var r = -c.x; var t = -c.y; var b = -c.y;
  if (p.x > 0) { l = textureLoad(velocity, p - vec2i(1, 0), 0).x; }
  if (p.x < size.x - 1) { r = textureLoad(velocity, p + vec2i(1, 0), 0).x; }
  if (p.y < size.y - 1) { t = textureLoad(velocity, p + vec2i(0, 1), 0).y; }
  if (p.y > 0) { b = textureLoad(velocity, p - vec2i(0, 1), 0).y; }
  divergence[p.y * size.x + p.x] = 0.5 * (r - l + t - b);
}
`;

  // ----- Pressure ------------------------------------------------------
  // A 16 by 16 tile loads a border as wide as the number of steps. The
  // interior then depends only on values in the tile, so it matches the
  // same number of full-grid passes. The first dispatch of a step also
  // applies the decay that used to be a pass of its own.
  var WGSL_PRESSURE = /* wgsl */ `
struct Solve { width : u32, height : u32, steps : u32, decay : f32 };
@group(0) @binding(0) var<uniform> S : Solve;
@group(0) @binding(1) var<storage, read> divergence : array<f32>;
@group(0) @binding(2) var<storage, read> before : array<f32>;
@group(0) @binding(3) var<storage, read_write> after : array<f32>;
const REACH = ${PRESSURE_REACH};
const SIDE = ${16 + PRESSURE_REACH * 2};
const CELLS = ${(16 + PRESSURE_REACH * 2) * (16 + PRESSURE_REACH * 2)};
var<workgroup> a : array<f32, CELLS>;
var<workgroup> b : array<f32, CELLS>;
var<workgroup> d : array<f32, CELLS>;

@compute @workgroup_size(256)
fn solve(@builtin(workgroup_id) tile : vec3u, @builtin(local_invocation_index) lane : u32) {
  let size = vec2i(i32(S.width), i32(S.height));
  let corner = vec2i(tile.xy) * 16 - REACH;
  for (var i = i32(lane); i < CELLS; i += 256) {
    let q = clamp(corner + vec2i(i % SIDE, i / SIDE), vec2i(0), size - 1);
    let at = q.y * size.x + q.x;
    a[i] = before[at] * S.decay;
    d[i] = divergence[at];
  }
  for (var n = 0; n < i32(S.steps); n++) {
    workgroupBarrier();
    for (var i = i32(lane); i < CELLS; i += 256) {
      // Each step can trust one cell less of the border.
      let local = vec2i(i % SIDE, i / SIDE);
      if (any(local <= vec2i(n)) || any(local >= vec2i(SIDE - 1 - n))) { continue; }
      let p = corner + local;
      if (any(p < vec2i(0)) || any(p >= size)) { continue; }
      // A wall cell is its own missing neighbour.
      let left = select(i - 1, i, p.x == 0);
      let right = select(i + 1, i, p.x == size.x - 1);
      let down = select(i - SIDE, i, p.y == 0);
      let up = select(i + SIDE, i, p.y == size.y - 1);
      if ((n & 1) == 0) { b[i] = (a[left] + a[right] + a[down] + a[up] - d[i]) * 0.25; }
      else { a[i] = (b[left] + b[right] + b[down] + b[up] - d[i]) * 0.25; }
    }
  }
  workgroupBarrier();
  let cell = vec2i(i32(lane % 16u), i32(lane / 16u));
  let p = vec2i(tile.xy) * 16 + cell;
  if (any(p >= size)) { return; }
  let i = (cell.y + REACH) * SIDE + cell.x + REACH;
  after[p.y * size.x + p.x] = select(a[i], b[i], (S.steps & 1u) == 1u);
}
`;

  var WGSL_PROJECT = WGSL_FIELD + /* wgsl */ `
@group(1) @binding(0) var velocity : texture_2d<f32>;
@group(1) @binding(1) var<storage, read> pressure : array<f32>;
@group(1) @binding(2) var dst : texture_storage_2d<rgba16float, write>;
@compute @workgroup_size(8, 8)
fn project(@builtin(global_invocation_id) id : vec3u) {
  let size = vec2i(textureDimensions(dst));
  let p = vec2i(id.xy);
  if (any(p >= size)) { return; }
  if (solidAt((vec2f(p) + 0.5) * F.velTexel) > 0.5) {
    textureStore(dst, p, vec4f(0.0, 0.0, 0.0, 1.0));
    return;
  }
  let row = p.y * size.x;
  let l = pressure[row + max(p.x - 1, 0)];
  let r = pressure[row + min(p.x + 1, size.x - 1)];
  let t = pressure[min(p.y + 1, size.y - 1) * size.x + p.x];
  let b = pressure[max(p.y - 1, 0) * size.x + p.x];
  let v = textureLoad(velocity, p, 0).xy - vec2f(r - l, t - b);
  textureStore(dst, p, vec4f(clamp(v, vec2f(-1000.0), vec2f(1000.0)), 0.0, 1.0));
}
`;

  var WGSL_ADVECT = WGSL_FIELD + /* wgsl */ `
@group(1) @binding(0) var velocity : texture_2d<f32>;
@group(1) @binding(1) var src : texture_2d<f32>;
@group(1) @binding(2) var dst : texture_storage_2d<rgba16float, write>;

fn carriedVelocity(id : vec2u, uv : vec2f) -> vec4f {
  if (solidAt(uv) > 0.5) { return vec4f(0.0); }
  // Moving solids prescribe the air's velocity in the cells they cover.
  if (F.useMoving > 0.5) {
    let body = textureSampleLevel(movingTex, lin, uv, 0.0);
    if (body.a > 0.5) { return vec4f(body.xy / F.velTexel, 0.0, 1.0); }
  }
  let at = uv - F.dt * textureLoad(velocity, id, 0).xy * F.velTexel;
  if (any(at < vec2f(0.0)) || any(at > vec2f(1.0))) { return vec4f(0.0); }
  var v = textureSampleLevel(velocity, lin, at, 0.0).xy * F.velDecay;
  if (F.useLiquid > 0.5) {
    let water = textureSampleLevel(liquidTex, lin, uv, 0.0);
    v = mix(v, waterFlow(water), water.b * (1.0 - exp(-12.0 * F.dt)));
  }
  return vec4f(v, 0.0, 1.0);
}
fn carriedDye(uv : vec2f) -> vec4f {
  if (solidAt(uv) > 0.5) { return vec4f(0.0); }
  var at = uv - F.dt * textureSampleLevel(velocity, lin, uv, 0.0).xy * F.velTexel;
  if (uv.y >= F.wind.y) { at.x -= F.wind.x; }
  if (any(at < vec2f(0.0)) || any(at > vec2f(1.0))) { return vec4f(0.0); }
  let c = textureSampleLevel(src, lin, at, 0.0);
  return vec4f(c.rgb * F.dyeDecay, c.a * F.heatDecay);
}
@compute @workgroup_size(8, 8)
fn advectVelocity(@builtin(global_invocation_id) id : vec3u) {
  if (any(id.xy >= textureDimensions(dst))) { return; }
  textureStore(dst, id.xy, carriedVelocity(id.xy, (vec2f(id.xy) + 0.5) * F.velTexel));
}
@compute @workgroup_size(8, 8)
fn advectDye(@builtin(global_invocation_id) id : vec3u) {
  if (any(id.xy >= textureDimensions(dst))) { return; }
  textureStore(dst, id.xy, carriedDye((vec2f(id.xy) + 0.5) * F.dyeTexel));
}
`;

  // ----- Obstacles -----------------------------------------------------
  // One mask, two lanes. The ambient smoke is blocked by rock and water;
  // the exhaust meets water through its own coupling field, so its lane
  // holds rock alone.
  var WGSL_MASK = /* wgsl */ `
struct Quad { rect : vec4f, lanes : vec4f };
@group(0) @binding(0) var<uniform> Q : Quad;
@group(0) @binding(1) var lin : sampler;
@group(0) @binding(2) var image : texture_2d<f32>;
struct Out { @builtin(position) pos : vec4f, @location(0) uv : vec2f };
@vertex
fn quadVS(@builtin(vertex_index) i : u32) -> Out {
  let c = vec2f(f32(i & 1u), f32((i >> 1u) & 1u));
  let at = mix(Q.rect.xy, Q.rect.zw, c);
  var out : Out;
  // World rows run down, field rows run up.
  out.pos = vec4f(at.x * 2.0 - 1.0, at.y * 2.0 - 1.0, 0.0, 1.0);
  out.uv = c;
  return out;
}
@fragment
fn quadFS(in : Out) -> @location(0) vec4f {
  return vec4f(textureSampleLevel(image, lin, in.uv, 0.0).a * Q.lanes.xy, 0.0, 1.0);
}
`;

  var WGSL_MOVING = /* wgsl */ `
struct Out { @builtin(position) pos : vec4f, @location(0) flow : vec2f };
@vertex
fn bodyVS(@location(0) at : vec2f, @location(1) flow : vec2f) -> Out {
  var out : Out;
  out.pos = vec4f(at.x, -at.y, 0.0, 1.0);
  out.flow = flow;
  return out;
}
@fragment
fn bodyFS(in : Out) -> @location(0) vec4f { return vec4f(in.flow, 0.0, 1.0); }
`;

  // ----- Display -------------------------------------------------------
  // The browser used to premultiply this colour while compositing. The
  // canvas is premultiplied now, so both fields can blend in one pass.
  var WGSL_DISPLAY = WGSL_FIELD + /* wgsl */ `
@group(1) @binding(0) var dye : texture_2d<f32>;
struct Out { @builtin(position) pos : vec4f, @location(0) uv : vec2f };
@vertex
fn viewVS(@builtin(vertex_index) i : u32) -> Out {
  let c = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  var out : Out;
  out.pos = vec4f(c.x * 2.0 - 1.0, 1.0 - c.y * 2.0, 0.0, 1.0);
  out.uv = vec2f(F.view.x + c.x * F.view.z, 1.0 - F.view.y - c.y * F.view.w);
  return out;
}
fn smokeAt(uv : vec2f) -> vec3f { return textureSampleLevel(dye, lin, uv, 0.0).rgb; }
fn bodyAt(uv : vec2f) -> f32 { return textureSampleLevel(movingTex, lin, uv, 0.0).a; }
@fragment
fn viewFS(in : Out) -> @location(0) vec4f {
  let uv = in.uv;
  let dx = vec2f(F.dyeTexel.x, 0.0);
  let dy = vec2f(0.0, F.dyeTexel.y);
  let cc = smokeAt(uv);
  let lc = smokeAt(uv - dx);
  let rc = smokeAt(uv + dx);
  let tc = smokeAt(uv + dy);
  let bc = smokeAt(uv - dy);
  var c = cc * 0.56 + (lc + rc + tc + bc) * 0.11;
  let sharp = F.optical.w;
  if (sharp > 0.0) { c = mix(c, cc, sharp); }
  if (all(c == vec3f(0.0))) { return vec4f(0.0); }
  if (F.shading > 0.5) {
    let n = normalize(vec3f(length(rc) - length(lc), length(tc) - length(bc), length(F.dyeTexel)));
    c *= clamp(n.z + 0.7, 0.7, 1.0);
  }
  let bare = c;
  var visible = 1.0 - smoothstep(0.35, 0.85, solidAt(uv));
  // Feather the coarse body mask, which shows through translucent gel.
  if (F.useMoving > 0.5) {
    let d = F.movingTexel * 1.25;
    visible *= 1.0 - bodyAt(uv) * 0.25
      - (bodyAt(uv + vec2f(d.x, 0.0)) + bodyAt(uv - vec2f(d.x, 0.0))
       + bodyAt(uv + vec2f(0.0, d.y)) + bodyAt(uv - vec2f(0.0, d.y))) * 0.125
      - (bodyAt(uv + d) + bodyAt(uv - d)
       + bodyAt(uv + vec2f(d.x, -d.y)) + bodyAt(uv + vec2f(-d.x, d.y))) * 0.0625;
  }
  if (F.useLiquid > 0.5) { visible *= 1.0 - textureSampleLevel(liquidTex, lin, uv, 0.0).a; }
  c *= visible;
  var a = max(c.r, max(c.g, c.b));
  let mass = max(bare.r, max(bare.g, bare.b));
  let absorbed = 1.0 - exp(-mass * F.optical.z);
  if (F.optical.x > 0.5) {
    c = F.optical.y * bare / max(mass, 0.0001);
    a = absorbed * visible;
  }
  if (sharp > 0.0) {
    let base = select(clamp(mass, 0.0, 1.0), absorbed, F.optical.x > 0.5);
    a = mix(base, smoothstep(0.06, 0.72, base), sharp) * visible;
  }
  a = saturate(a);
  return vec4f(saturate(c) * a, a);
}
`;

  var PHYSICS = { HEAT: 0, COOLING: 1, BUOYANCY: 0, WEIGHT: 0, VISCOSITY: 0, EDGE_SPIN: 0 };
  var PHYSICS_LIMITS = { HEAT: [0, 4], COOLING: [0, 6], BUOYANCY: [0, 500],
    WEIGHT: [0, 300], VISCOSITY: [0, 30], EDGE_SPIN: [-250, 250] };
  var CLEAR = { r: 0, g: 0, b: 0, a: 0 };

  // ----- Pipelines -----------------------------------------------------
  function buildPipelines(hub) {
    var dev = hub.device, C = GPUShaderStage.COMPUTE, FR = GPUShaderStage.FRAGMENT, ALL = C | FR | GPUShaderStage.VERTEX;
    function layout(label, entries) {
      return dev.createBindGroupLayout({ label: 'smoke.' + label, entries: entries.map(function (e, i) {
        return Object.assign({ binding: i }, e);
      }) });
    }
    var image = { visibility: C, texture: {} }, seen = { visibility: C | FR, texture: {} };
    var store = { visibility: C, storageTexture: { access: 'write-only', format: 'rgba16float' } };
    var reads = { visibility: C, buffer: { type: 'read-only-storage' } }, writes = { visibility: C, buffer: { type: 'storage' } };
    var uniform = { visibility: ALL, buffer: { type: 'uniform' } }, sampler = { visibility: C | FR, sampler: {} };
    var L = hub.layouts = {
      field: layout('field', [uniform, sampler, seen, seen, seen, reads]),
      seed: layout('seed', [image, store]),
      forces: layout('forces', [image, image, store]),
      divergence: layout('divergence', [image, writes]),
      pressure: layout('pressure', [uniform, reads, reads, writes]),
      project: layout('project', [image, reads, store]),
      mask: layout('mask', [uniform, sampler, seen]),
      display: layout('display', [seen])
    };
    function module(label, code) { return dev.createShaderModule({ label: 'smoke.' + label, code: code }); }
    var pipes = hub.pipes = {}, work = [];
    function compute(name, mod, entry, layouts) {
      work.push(dev.createComputePipelineAsync({ label: 'smoke.' + name,
        layout: dev.createPipelineLayout({ bindGroupLayouts: layouts }),
        compute: { module: mod, entryPoint: entry } }).then(function (p) { pipes[name] = p; }));
    }
    function render(name, layouts, desc) {
      desc.label = 'smoke.' + name;
      desc.layout = dev.createPipelineLayout({ bindGroupLayouts: layouts });
      work.push(dev.createRenderPipelineAsync(desc).then(function (p) { pipes[name] = p; }));
    }
    var seed = module('seed', WGSL_SEED), advect = module('advect', WGSL_ADVECT);
    compute('seedVelocity', seed, 'seedVelocity', [L.field, L.seed]);
    compute('seedDye', seed, 'seedDye', [L.field, L.seed]);
    compute('forces', module('forces', WGSL_FORCES), 'forces', [L.field, L.forces]);
    compute('divergence', module('divergence', WGSL_DIVERGENCE), 'diverge', [L.divergence]);
    compute('pressure', module('pressure', WGSL_PRESSURE), 'solve', [L.pressure]);
    compute('project', module('project', WGSL_PROJECT), 'project', [L.field, L.project]);
    compute('advectVelocity', advect, 'advectVelocity', [L.field, L.forces]);
    compute('advectDye', advect, 'advectDye', [L.field, L.forces]);
    // Coverage over coverage, per lane. A quad that owns one lane writes
    // zero to the other and leaves it unchanged.
    var mask = module('mask', WGSL_MASK), moving = module('bodies', WGSL_MOVING), view = module('display', WGSL_DISPLAY);
    render('mask', [L.mask], { vertex: { module: mask, entryPoint: 'quadVS' },
      fragment: { module: mask, entryPoint: 'quadFS', targets: [{ format: 'rg8unorm', blend: {
        color: { srcFactor: 'one', dstFactor: 'one-minus-src', operation: 'add' },
        alpha: { srcFactor: 'one', dstFactor: 'zero', operation: 'add' } } }] },
      primitive: { topology: 'triangle-strip' } });
    render('bodies', [], { vertex: { module: moving, entryPoint: 'bodyVS', buffers: [{ arrayStride: 16, attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x2' }, { shaderLocation: 1, offset: 8, format: 'float32x2' }] }] },
      fragment: { module: moving, entryPoint: 'bodyFS', targets: [{ format: 'rgba16float' }] },
      primitive: { topology: 'triangle-list' } });
    var over = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' };
    render('display', [L.field, L.display], { vertex: { module: view, entryPoint: 'viewVS' },
      fragment: { module: view, entryPoint: 'viewFS', targets: [{ format: hub.format, blend: { color: over, alpha: over } }] },
      primitive: { topology: 'triangle-list' } });
    return Promise.all(work);
  }

  // Sources wait here until the field next steps. The arrays are the
  // storage buffer's layout: velocity first, dye from MAX_SPLATS on.
  function createBatch() {
    return { x: 0, y: 0, velocity: 0, dye: 0, iterations: 0, data: new Float32Array(MAX_SPLATS * 2 * 8) };
  }
  function emptyBatch(b) { b.x = b.y = b.velocity = b.dye = 0; return b; }
  function batchHasWork(b) { return b.velocity > 0 || b.dye > 0 || b.x !== 0 || b.y !== 0; }

  function dispatch(pass, pipe, group, x, y) {
    pass.setPipeline(pipe);
    pass.setBindGroup(1, group);
    pass.dispatchWorkgroups(x, y);
  }

  // Cache keys leave room for the alternating resources of each pass.
  var SEED_VELOCITY = 0, SEED_DYE = 2, FORCES = 4, DIVERGENCE = 8, PROJECT = 10,
    ADVECT_VELOCITY = 14, ADVECT_DYE = 16, DISPLAY = 20, SOLVE = 24;

  // ----- One smoke field -----------------------------------------------
  function createField(hub, lane) {
    var config = {
      SIM_RESOLUTION: 256, DYE_RESOLUTION: 1024, DENSITY_DISSIPATION: 1.6, VELOCITY_DISSIPATION: 0.4,
      PRESSURE: 0.8, PRESSURE_ITERATIONS: 25, CURL: 26, SPLAT_RADIUS: 0.22, SHADING: true,
      OPTICAL_DENSITY: 0, OPTICAL_BRIGHTNESS: 0.9, OPTICAL_ABSORPTION: 1, EDGE_SHARPNESS: 0,
      wind_x: 0, wind_above_y: 0
    };
    var physics = Object.assign({}, PHYSICS), physicsTarget = Object.assign({}, PHYSICS), easing = 0;
    var ready = false, width = 0, height = 0;
    var host = new Float32Array(FIELD_FLOATS), uniform = null, splatBuffer = null;
    var solveBuffers = [], solveSteps = 0, solveDecay = NaN;
    var simW = 0, simH = 0, inkW = 0, inkH = 0;
    // velocity[velocityAt] holds the field between frames. The third plane
    // and the other of the pair are scratch.
    var velocity = [], velocityAt = 0, dye = [], dyeAt = 0, pressure = [], pressureAt = 0, divergence = null;
    var groups = [], fieldGroup = null;
    var batch = createBatch(), stepping = null, spareBatch = createBatch();
    var blank = true, wipe = false, masked = false;
    var moving = null, movingActive = false, movingBuffer = null, movingBytes = 0, movingFloats = 0, movingDirty = false;
    var movingVerts = new Float32Array(0), movingHistory = new WeakMap();
    var liquid = null, liquidActive = false, liquidField = new Float32Array(0), liquidPixels = new Uint8Array(0);
    var liquidW = 0, liquidH = 0, liquidScaleX = 0, liquidScaleY = 0;
    var weightX = new Float32Array(3), weightY = new Float32Array(3);
    // What the current submission does with this field.
    var frame = { work: null, seeded: false, stepped: false, wipe: false };

    function plane(label, w, h, format, usage) {
      var t = hub.device.createTexture({ label: 'smoke.' + label, size: [w, h], format: format, usage: usage });
      return { texture: t, view: t.createView(), w: w, h: h };
    }
    function sized(resolution, across) {
      var aspect = width / height;
      if (aspect < 1) aspect = 1 / aspect;
      return across === width > height ? Math.round(resolution * aspect) : Math.round(resolution);
    }
    function release() {
      velocity.concat(dye).forEach(function (t) { t.texture.destroy(); });
      pressure.forEach(function (b) { b.destroy(); });
      if (divergence) divergence.destroy();
      velocity = []; dye = []; pressure = []; divergence = null;
    }
    function reset() {
      emptyBatch(batch);
      if (stepping) { spareBatch = emptyBatch(stepping); stepping = null; }
      blank = true;
      movingActive = movingDirty = liquidActive = false;
      movingHistory = new WeakMap();
    }
    function allocate() {
      var usage = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT, i;
      release();
      simW = sized(config.SIM_RESOLUTION, true); simH = sized(config.SIM_RESOLUTION, false);
      inkW = sized(config.DYE_RESOLUTION, true); inkH = sized(config.DYE_RESOLUTION, false);
      for (i = 0; i < 3; i++) velocity.push(plane('velocity', simW, simH, 'rgba16float', usage));
      for (i = 0; i < 2; i++) dye.push(plane('dye', inkW, inkH, 'rgba16float', usage));
      for (i = 0; i < 3; i++) {
        var b = hub.device.createBuffer({ label: 'smoke.scalar', size: simW * simH * 4,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
        if (i < 2) pressure.push(b); else divergence = b;
      }
      velocityAt = dyeAt = pressureAt = 0;
      groups = []; solveSteps = 0; wipe = false;
      reset();
      api.simW = simW; api.simH = simH;
    }
    function bindField() {
      fieldGroup = hub.device.createBindGroup({ label: 'smoke.field', layout: hub.layouts.field, entries: [
        { binding: 0, resource: { buffer: uniform } }, { binding: 1, resource: hub.sampler },
        { binding: 2, resource: hub.mask ? hub.mask.view : hub.emptyView },
        { binding: 3, resource: moving ? moving.view : hub.emptyView },
        { binding: 4, resource: liquid ? liquid.view : hub.emptyView },
        { binding: 5, resource: { buffer: splatBuffer } }] });
    }
    // Buffers and views are both accepted; undefined slots are left out.
    function bind(key, layout, a, b, c, d) {
      var group = groups[key];
      if (group) return group;
      var entries = [];
      [a, b, c, d].forEach(function (r, i) {
        if (r) entries.push({ binding: i, resource: r instanceof GPUBuffer ? { buffer: r } : r });
      });
      return groups[key] = hub.device.createBindGroup({ label: 'smoke.pass', layout: hub.layouts[layout], entries: entries });
    }

    // ----- Recorded operations ---------------------------------------
    function room(dyed) {
      // A full batch leaves early. The first submission may only carry the
      // step before it, so allow two.
      for (var tries = 0; (dyed ? batch.dye : batch.velocity) >= MAX_SPLATS && tries < 2; tries++) hub.submit(null);
      return (dyed ? batch.dye : batch.velocity) < MAX_SPLATS;
    }
    function record(at, x, y, radius, heat, r, g, b) {
      var data = batch.data, aspect = width / height, spread = (radius != null ? radius : config.SPLAT_RADIUS) / 100;
      at *= 8;
      data[at] = x; data[at + 1] = y; data[at + 2] = aspect > 1 ? spread * aspect : spread; data[at + 3] = heat;
      data[at + 4] = r; data[at + 5] = g; data[at + 6] = b;
    }
    function splatVelocity(x, y, dx, dy, radius) {
      if (ready && room(false)) record(batch.velocity++, x, y, radius, 0, dx, dy, 0);
    }
    function splat(x, y, dx, dy, color, radius) {
      if (!ready) return;
      splatVelocity(x, y, dx, dy, radius);
      if ((color.r === 0 && color.g === 0 && color.b === 0) || !room(true)) return;
      record(MAX_SPLATS + batch.dye++, x, y, radius, physics.HEAT * Math.max(color.r, color.g, color.b), color.r, color.g, color.b);
      blank = false;
    }
    function scroll(dx, dy) {
      if (!ready || (!dx && !dy) || Math.abs(dx) > 1.5 || Math.abs(dy) > 1.5) return;
      batch.x += dx; batch.y -= dy;
      // Chimney and blast smoke is added after the step. Those sources
      // belong to the previous camera, so they move with the field.
      for (var i = 0; i < batch.velocity; i++) { batch.data[i * 8] -= dx; batch.data[i * 8 + 1] += dy; }
      for (i = MAX_SPLATS; i < MAX_SPLATS + batch.dye; i++) { batch.data[i * 8] -= dx; batch.data[i * 8 + 1] += dy; }
    }
    function step(dt) {
      if (!ready || dt <= 0) return;
      if (stepping) hub.submit(null);
      if (easing > 0) {
        var blend = Math.min(1, dt / easing);
        for (var key in physics) physics[key] += (physicsTarget[key] - physics[key]) * blend;
        easing = Math.max(0, easing - dt);
      }
      host[6] = dt; host[7] = config.CURL;
      host[8] = physics.BUOYANCY; host[9] = physics.WEIGHT; host[10] = physics.EDGE_SPIN;
      host[11] = physics.VISCOSITY > 0 ? 1 - Math.exp(-physics.VISCOSITY * dt) : 0;
      host[12] = 1 / (1 + config.VELOCITY_DISSIPATION * dt);
      host[13] = 1 / (1 + config.DENSITY_DISSIPATION * dt);
      host[14] = Math.exp(-physics.COOLING * dt);
      host[15] = Math.max(0, Math.min(0.99, config.PRESSURE));
      host[16] = dt * (config.wind_x || 0);
      host[17] = config.wind_above_y != null ? config.wind_above_y : 0;
      stepping = batch;
      stepping.iterations = Math.max(1, config.PRESSURE_ITERATIONS | 0);
      batch = spareBatch || createBatch();
      spareBatch = null;
    }

    // Same boundary construction as SmokeFluid.setMovingBodies. Bodies
    // outside the field keep their history but add no triangles.
    function setMovingBodies(bodies, originX, originY, domainW, domainH, dt, w, h, skipGuests) {
      if (!ready || dt <= 0) return;
      var needed = 0;
      for (var i = 0; i < bodies.length; i++) needed += bodies[i].ringN * 12;
      if (movingVerts.length < needed) movingVerts = new Float32Array(Math.max(needed, movingVerts.length * 2, 4096));
      var n = 0, verts = movingVerts;
      var speed = Math.min(1000, 1.5 / dt), limitX = speed / simW, limitY = speed / simH;
      for (var bi = 0; bi < bodies.length; bi++) {
        var b = bodies[bi], rn = b.ringN;
        if (rn < 3 || (skipGuests && b.guest)) continue;
        var history = movingHistory.get(b), fresh = !history || history.length !== rn * 4;
        if (fresh) { history = new Float32Array(rn * 4); movingHistory.set(b, history); }
        var cx = 0, cy = 0, vx = 0, vy = 0, x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
        for (var j = 0; j < rn; j++) {
          var ri = b.ring[j], x = b.px[ri], y = b.py[ri], hi = j * 4;
          var dx = fresh ? 0 : (x - history[hi]) / (dt * domainW);
          var dy = fresh ? 0 : (history[hi + 1] - y) / (dt * domainH);
          dx = Math.max(-limitX, Math.min(limitX, dx));
          dy = Math.max(-limitY, Math.min(limitY, dy));
          history[hi] = x; history[hi + 1] = y; history[hi + 2] = dx; history[hi + 3] = dy;
          cx += x; cy += y; vx += dx; vy += dy;
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
        cx /= rn; cy /= rn; vx /= rn; vy /= rn;
        if (!isFinite(cx + cy + vx + vy)) continue;
        if (x1 < originX || x0 > originX + domainW || y1 < originY || y0 > originY + domainH) continue;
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
      movingActive = movingDirty = n > 0;
      movingFloats = n;
      if (!movingActive) return;
      if (!moving || moving.w !== w || moving.h !== h) {
        if (moving) moving.texture.destroy();
        moving = plane('moving', w, h, 'rgba16float', GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT);
        host[36] = 1 / w; host[37] = 1 / h;
        fieldGroup = null;
      }
      if (verts.byteLength > movingBytes) {
        if (movingBuffer) movingBuffer.destroy();
        movingBytes = verts.byteLength;
        movingBuffer = hub.device.createBuffer({ label: 'smoke.bodies', size: movingBytes,
          usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
      }
      hub.device.queue.writeBuffer(movingBuffer, 0, verts.buffer, 0, n * 4);
    }

    // Same reconstruction as SmokeFluid.setLiquidField, from the CPU mirror.
    function setLiquidField(x, y, vx, vy, count, originX, originY, domainW, domainH, restDensity, frozen) {
      liquidActive = false;
      if (!ready || !count || domainW <= 0 || domainH <= 0) return;
      var w = Math.max(2, Math.min(256, Math.ceil(domainW / 5)));
      var h = Math.max(2, Math.min(192, Math.ceil(domainH / 5)));
      if (w !== liquidW || h !== liquidH) {
        liquidW = w; liquidH = h;
        liquidField = new Float32Array(w * h * 3);
        liquidPixels = new Uint8Array(w * h * 4);
      }
      var field = liquidField, wx = weightX, wy = weightY;
      field.fill(0);
      var sx = w / domainW, sy = h / domainH, rest = Math.max(0.001, restDensity / (sx * sy));
      for (var i = 0; i < count; i++) {
        if (frozen && frozen[i]) continue;
        var px = (x[i] - originX) * sx - 0.5, py = (domainH - y[i] + originY) * sy - 0.5;
        var ux = vx[i], uy = -vy[i];
        if (!isFinite(px + py + ux + uy) || px < -1 || px > w || py < -1 || py > h) continue;
        var bx = Math.floor(px - 0.5), by = Math.floor(py - 0.5), fx = px - bx, fy = py - by;
        wx[0] = 0.5 * (1.5 - fx) * (1.5 - fx); wx[1] = 0.75 - (fx - 1) * (fx - 1); wx[2] = 0.5 * (fx - 0.5) * (fx - 0.5);
        wy[0] = 0.5 * (1.5 - fy) * (1.5 - fy); wy[1] = 0.75 - (fy - 1) * (fy - 1); wy[2] = 0.5 * (fy - 0.5) * (fy - 0.5);
        for (var r = 0; r < 3; r++) {
          var row = by + r;
          if (row < 0 || row >= h) continue;
          for (var c = 0; c < 3; c++) {
            var col = bx + c;
            if (col < 0 || col >= w) continue;
            var weight = wx[c] * wy[r], at = (row * w + col) * 3;
            field[at] += weight; field[at + 1] += weight * ux; field[at + 2] += weight * uy;
          }
        }
        liquidActive = true;
      }
      if (!liquidActive) return;
      var top = 600, out = liquidPixels;
      liquidScaleX = top / domainW; liquidScaleY = top / domainH;
      for (var j = 0, k = 0; j < field.length; j += 3, k += 4) {
        var n = field[j];
        if (n === 0) { out[k] = out[k + 1] = 128; out[k + 2] = out[k + 3] = 0; continue; }
        var density = n / rest;
        var dx = n > 0.0001 ? field[j + 1] / n : 0, dy = n > 0.0001 ? field[j + 2] / n : 0;
        out[k] = Math.round(128 + 127 * Math.max(-1, Math.min(1, dx / top)));
        out[k + 1] = Math.round(128 + 127 * Math.max(-1, Math.min(1, dy / top)));
        out[k + 2] = Math.round(255 * Math.min(1, density * 1.6));
        var cover = Math.max(0, Math.min(1, (density - 0.35) / 0.65));
        out[k + 3] = Math.round(255 * cover * cover * (3 - 2 * cover));
      }
      if (!liquid || liquid.w !== w || liquid.h !== h) {
        if (liquid) liquid.texture.destroy();
        liquid = plane('liquid', w, h, 'rgba8unorm', GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST);
        fieldGroup = null;
      }
      hub.device.queue.writeTexture({ texture: liquid.texture }, out, { bytesPerRow: w * 4 }, [w, h]);
    }

    // ----- Encoding --------------------------------------------------
    // Upload what this submission needs. True when the field has passes.
    function prepare(showing) {
      frame.work = null; frame.seeded = frame.stepped = frame.wipe = false;
      if (!ready) return false;
      frame.wipe = wipe; wipe = false;
      if (stepping) { frame.work = stepping; frame.stepped = true; }
      else if (batchHasWork(batch)) { frame.work = batch; batch = spareBatch || createBatch(); spareBatch = null; }
      var work = frame.work, queue = hub.device.queue;
      frame.seeded = !!work && batchHasWork(work);
      if (!work && !frame.wipe && !showing) return false;
      host[0] = 1 / simW; host[1] = 1 / simH; host[2] = 1 / inkW; host[3] = 1 / inkH;
      host[4] = work ? work.x : 0; host[5] = work ? work.y : 0;
      host[18] = masked ? 1 : 0; host[19] = movingActive ? 1 : 0;
      host[20] = liquidScaleX; host[21] = liquidScaleY; host[22] = liquidActive ? 1 : 0; host[23] = lane;
      host[24] = width / height; host[25] = work ? work.velocity : 0; host[26] = work ? work.dye : 0;
      host[27] = config.SHADING ? 1 : 0;
      host[28] = config.OPTICAL_DENSITY; host[29] = config.OPTICAL_BRIGHTNESS;
      host[30] = config.OPTICAL_ABSORPTION; host[31] = config.EDGE_SHARPNESS;
      host.set(hub.viewRect, 32);
      queue.writeBuffer(uniform, 0, host);
      if (work) {
        if (work.velocity) queue.writeBuffer(splatBuffer, 0, work.data, 0, work.velocity * 8);
        if (work.dye) queue.writeBuffer(splatBuffer, MAX_SPLATS * 32, work.data, MAX_SPLATS * 8, work.dye * 8);
        if (frame.stepped) { writeSolve(work.iterations); frame.iterations = work.iterations; }
        spareBatch = emptyBatch(work);
        if (frame.stepped) stepping = null;
      }
      if (!fieldGroup) bindField();
      return frame.seeded || frame.stepped || frame.wipe;
    }
    // The first dispatch decays the carried pressure, the rest do not.
    function writeSolve(iterations) {
      if (iterations === solveSteps && host[15] === solveDecay) return;
      solveSteps = iterations; solveDecay = host[15];
      for (var i = 0, left = iterations; left > 0; i++, left -= PRESSURE_REACH) {
        if (!solveBuffers[i]) solveBuffers[i] = hub.device.createBuffer({ label: 'smoke.solve', size: 16,
          usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
        var data = new ArrayBuffer(16);
        new Uint32Array(data).set([simW, simH, Math.min(PRESSURE_REACH, left)]);
        new Float32Array(data)[3] = i === 0 ? host[15] : 1;
        hub.device.queue.writeBuffer(solveBuffers[i], 0, data);
      }
    }
    function encodeWipe(enc) {
      velocity.concat(dye).forEach(function (t) {
        enc.beginRenderPass({ label: 'smoke.clear', colorAttachments: [{ view: t.view, loadOp: 'clear',
          storeOp: 'store', clearValue: CLEAR }] }).end();
      });
      pressure.forEach(function (b) { enc.clearBuffer(b); });
    }
    function encodeBodies(enc) {
      movingDirty = false;
      var pass = enc.beginRenderPass({ label: 'smoke.bodies', colorAttachments: [{ view: moving.view, loadOp: 'clear',
        storeOp: 'store', clearValue: CLEAR }] });
      pass.setPipeline(hub.pipes.bodies);
      pass.setVertexBuffer(0, movingBuffer);
      pass.draw(movingFloats / 4);
      pass.end();
    }
    function encodeStep(pass) {
      var P = hub.pipes, sx = Math.ceil(simW / 8), sy = Math.ceil(simH / 8), ix = Math.ceil(inkW / 8), iy = Math.ceil(inkH / 8);
      var a = velocityAt, d = dyeAt;
      pass.setBindGroup(0, fieldGroup);
      if (frame.seeded) {
        dispatch(pass, P.seedVelocity, bind(SEED_VELOCITY + a, 'seed', velocity[a].view, velocity[1 - a].view), sx, sy);
        dispatch(pass, P.seedDye, bind(SEED_DYE + d, 'seed', dye[d].view, dye[1 - d].view), ix, iy);
        velocityAt = a = 1 - a;
        dyeAt = d = 1 - d;
      }
      if (!frame.stepped) return;
      dispatch(pass, P.forces, bind(FORCES + a + d * 2, 'forces', velocity[a].view, dye[d].view, velocity[2].view), sx, sy);
      pass.setPipeline(P.divergence);
      pass.setBindGroup(0, bind(DIVERGENCE, 'divergence', velocity[2].view, divergence));
      pass.dispatchWorkgroups(sx, sy);
      pass.setPipeline(P.pressure);
      for (var i = 0, left = frame.iterations; left > 0; i++, left -= PRESSURE_REACH) {
        pass.setBindGroup(0, bind(SOLVE + i * 2 + pressureAt, 'pressure', solveBuffers[i], divergence,
          pressure[pressureAt], pressure[1 - pressureAt]));
        pass.dispatchWorkgroups(Math.ceil(simW / 16), Math.ceil(simH / 16));
        pressureAt = 1 - pressureAt;
      }
      pass.setBindGroup(0, fieldGroup);
      dispatch(pass, P.project, bind(PROJECT + pressureAt + a * 2, 'project', velocity[2].view, pressure[pressureAt],
        velocity[1 - a].view), sx, sy);
      dispatch(pass, P.advectVelocity, bind(ADVECT_VELOCITY + a, 'forces', velocity[1 - a].view, hub.emptyView,
        velocity[a].view), sx, sy);
      dispatch(pass, P.advectDye, bind(ADVECT_DYE + a + d * 2, 'forces', velocity[a].view, dye[d].view,
        dye[1 - d].view), ix, iy);
      dyeAt = 1 - d;
    }
    function encodeDisplay(pass) {
      pass.setBindGroup(0, fieldGroup);
      pass.setBindGroup(1, bind(DISPLAY + dyeAt, 'display', dye[dyeAt].view));
      pass.draw(3);
    }

    var api = {
      config: config, simW: 0, simH: 0, physicsVersion: 1, shown: false, frame: frame,
      init: function (domain, options) {
        if (ready) return true;
        if (!hub.device) return false;
        for (var k in options || {}) if (k in config) config[k] = options[k];
        width = domain.width; height = domain.height;
        uniform = hub.device.createBuffer({ label: 'smoke.uniforms', size: FIELD_FLOATS * 4,
          usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
        splatBuffer = hub.device.createBuffer({ label: 'smoke.sources', size: MAX_SPLATS * 2 * 32,
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
        allocate();
        return ready = true;
      },
      isReady: function () { return ready && !hub.failed; },
      resize: function (w, h, force) {
        if (!ready || (w === width && h === height && !force)) return;
        width = w; height = h;
        allocate();
      },
      splat: splat, splatVelocity: splatVelocity, scroll: scroll, step: step,
      setMovingBodies: setMovingBodies, setLiquidField: setLiquidField,
      setObstacleAlpha: function (source) {
        masked = !!source;
        if (source) hub.maskFromCanvas(lane, source);
      },
      setMasked: function (on) { masked = on; },
      clearObstacle: function () { masked = false; },
      clear: function () { if (ready) { reset(); wipe = true; } },
      // The hub draws every field shown since the last present() at once.
      displayPass: function () { api.shown = ready && !blank; },
      setPhysics: function (values, seconds) {
        values = values || {};
        for (var key in PHYSICS) {
          var value = Number(values[key]);
          if (values[key] == null || !isFinite(value)) value = PHYSICS[key];
          physicsTarget[key] = Math.max(PHYSICS_LIMITS[key][0], Math.min(PHYSICS_LIMITS[key][1], value));
        }
        easing = isFinite(seconds) ? Math.max(0, Math.min(5, seconds)) : 0.35;
        if (!easing) Object.assign(physics, physicsTarget);
        return api.getPhysics();
      },
      getPhysics: function () { return Object.assign({}, physicsTarget); },
      getCanvas: function () { return hub.renderCanvas; },
      // For the hub.
      prepare: prepare, encodeWipe: encodeWipe, encodeBodies: encodeBodies, encodeStep: encodeStep, encodeDisplay: encodeDisplay,
      hasBodies: function () { return movingDirty; },
      rebind: function () { fieldGroup = null; },
      dispose: function () {
        release();
        [uniform, splatBuffer, movingBuffer].concat(solveBuffers).forEach(function (b) { if (b) b.destroy(); });
        if (moving) moving.texture.destroy();
        if (liquid) liquid.texture.destroy();
        uniform = splatBuffer = movingBuffer = moving = liquid = null; solveBuffers = [];
        ready = false;
      }
    };
    return api;
  }

  // ----- Both fields, one submission ------------------------------------
  function create(opts) {
    opts = opts || {};
    var hub = {
      available: false, pipelinesReady: false, failed: false,
      device: null, renderCanvas: null, context: null, format: null, sampler: null, emptyView: null, mask: null,
      viewRect: new Float32Array([0, 0, 1, 1]), viewBottom: 0, submissions: 0, readyPromise: null
    };
    var maskParts = [], maskDirty = false, quads = [], images = {}, holding = false;

    function start(device) {
      if (!device) throw new Error('no shared WebGPU device');
      hub.device = device;
      hub.format = navigator.gpu.getPreferredCanvasFormat();
      hub.renderCanvas = opts.canvas || document.createElement('canvas');
      hub.context = hub.renderCanvas.getContext('webgpu');
      if (!hub.context) throw new Error('no WebGPU canvas for smoke');
      hub.context.configure({ device: device, format: hub.format, alphaMode: 'premultiplied' });
      hub.sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
      hub.emptyView = device.createTexture({ label: 'smoke.empty', size: [1, 1], format: 'rgba8unorm',
        usage: GPUTextureUsage.TEXTURE_BINDING }).createView();
      device.lost.then(function () { hub.failed = true; hub.available = false; });
      hub.available = true;
      return buildPipelines(hub).then(function () { return hub.pipelinesReady = !hub.failed; });
    }

    // ----- Obstacle mask ---------------------------------------------
    function image(name, w, h, usage) {
      var held = images[name];
      if (held && held.w === w && held.h === h) return held;
      if (held) held.texture.destroy();
      var t = hub.device.createTexture({ label: 'smoke.' + name, size: [w, h], format: 'rgba8unorm',
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | (usage || 0) });
      return images[name] = { texture: t, view: t.createView(), w: w, h: h, version: -1, groups: [] };
    }
    function fromCanvas(name, source) {
      var held = image(name, source.width, source.height, GPUTextureUsage.RENDER_ATTACHMENT);
      hub.device.queue.copyExternalImageToTexture({ source: source },
        { texture: held.texture, premultipliedAlpha: true }, [source.width, source.height]);
      return held;
    }
    function ensureMask(w, h) {
      if (hub.mask && hub.mask.w === w && hub.mask.h === h) return;
      if (hub.mask) hub.mask.texture.destroy();
      var t = hub.device.createTexture({ label: 'smoke.mask', size: [w, h], format: 'rg8unorm',
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT });
      hub.mask = { texture: t, view: t.createView(), w: w, h: h };
      hub.ambient.rebind(); hub.exhaust.rebind();
    }
    // Rectangles are [left, top, right, bottom] as fractions of the smoke's
    // domain. Versions change with the pixels, so a moving camera reuses
    // the uploaded images.
    hub.paintMask = function (w, h, terrain, terrainVersion, terrainRect, water, waterVersion, waterRect) {
      ensureMask(w, h);
      var held = images.terrain;
      if (!held || held.version !== terrainVersion || held.w !== terrain.width || held.h !== terrain.height) {
        held = fromCanvas('terrain', terrain);
        held.version = terrainVersion;
      }
      maskParts.length = 0;
      maskParts.push({ image: held, rect: terrainRect, lanes: [1, 1], lane: -1 });
      if (water) {
        var wet = image('water', water.width, water.height);
        if (wet.version !== waterVersion) {
          wet.version = waterVersion;
          hub.device.queue.writeTexture({ texture: wet.texture }, water.data, { bytesPerRow: water.width * 4 },
            [water.width, water.height]);
        }
        maskParts.push({ image: wet, rect: waterRect, lanes: [1, 0], lane: -1 });
      }
      maskDirty = true;
    };
    // During a zoom, and at the edge of the world, the game still paints
    // the whole mask on a canvas. Each field then supplies its own lane.
    hub.maskFromCanvas = function (lane, source) {
      ensureMask(source.width, source.height);
      var held = fromCanvas('lane' + lane, source);
      maskParts = maskParts.filter(function (p) { return p.lane >= 0 && p.lane !== lane; });
      maskParts.push({ image: held, rect: [0, 0, 1, 1], lanes: lane ? [0, 1] : [1, 0], lane: lane });
      maskDirty = true;
    };
    function encodeMask(enc) {
      maskDirty = false;
      var pass = enc.beginRenderPass({ label: 'smoke.mask', colorAttachments: [{ view: hub.mask.view, loadOp: 'clear',
        storeOp: 'store', clearValue: CLEAR }] });
      pass.setPipeline(hub.pipes.mask);
      for (var i = 0; i < maskParts.length; i++) {
        var part = maskParts[i], quad = quads[i], groups = part.image.groups;
        if (!quad) quad = quads[i] = { host: new Float32Array(8), buffer: hub.device.createBuffer({ label: 'smoke.maskQuad',
          size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }) };
        quad.host.set(part.rect); quad.host.set(part.lanes, 4);
        hub.device.queue.writeBuffer(quad.buffer, 0, quad.host);
        if (!groups[i]) groups[i] = hub.device.createBindGroup({ label: 'smoke.maskPart', layout: hub.layouts.mask,
          entries: [{ binding: 0, resource: { buffer: quad.buffer } }, { binding: 1, resource: hub.sampler },
            { binding: 2, resource: part.image.view }] });
        pass.setBindGroup(0, groups[i]);
        pass.draw(4);
      }
      pass.end();
    }

    // ----- Frame ------------------------------------------------------
    // Submit recorded work. With a view it also draws the fields shown.
    hub.submit = function (view) {
      if (!hub.pipelinesReady || hub.failed) return;
      var A = hub.ambient, B = hub.exhaust;
      var a = A.prepare(!!view && A.shown), b = B.prepare(!!view && B.shown);
      if (!a && !b && !view) return;
      var enc = hub.device.createCommandEncoder({ label: 'smoke.frame' });
      if (a || b) {
        if (maskDirty) encodeMask(enc);
        if (a && A.frame.wipe) A.encodeWipe(enc);
        if (b && B.frame.wipe) B.encodeWipe(enc);
        if (a && A.frame.stepped && A.hasBodies()) A.encodeBodies(enc);
        if (b && B.frame.stepped && B.hasBodies()) B.encodeBodies(enc);
        if (A.frame.work || B.frame.work) {
          var pass = enc.beginComputePass({ label: 'smoke.step' });
          if (A.frame.work) A.encodeStep(pass);
          if (B.frame.work) B.encodeStep(pass);
          pass.end();
        }
      }
      if (view) {
        var show = enc.beginRenderPass({ label: 'smoke.display', colorAttachments: [{ view: view, loadOp: 'clear',
          storeOp: 'store', clearValue: CLEAR }] });
        var cv = hub.renderCanvas, bottom = Math.max(0, Math.min(cv.height, cv.height - hub.viewBottom));
        if ((A.shown || B.shown) && bottom > 0) {
          show.setPipeline(hub.pipes.display);
          show.setScissorRect(0, 0, cv.width, bottom);
          if (A.shown) A.encodeDisplay(show);
          if (B.shown) B.encodeDisplay(show);
        }
        show.end();
      }
      hub.device.queue.submit([enc.finish()]);
      hub.submissions++;
    };
    // Returns whether the canvas holds smoke. An empty canvas is presented
    // once and then left alone, so a quiet sky costs nothing.
    hub.present = function () {
      if (!hub.pipelinesReady || hub.failed) return false;
      var any = hub.ambient.shown || hub.exhaust.shown;
      hub.submit(any || holding ? hub.context.getCurrentTexture().createView() : null);
      hub.ambient.shown = hub.exhaust.shown = false;
      return holding = any;
    };
    // The canvas covers the view; rect is the view's place in the domain,
    // and bottom is the strip under the console, in canvas pixels.
    hub.view = function (w, h, rect, bottom) {
      if (hub.renderCanvas.width !== w) { hub.renderCanvas.width = w; holding = true; }
      if (hub.renderCanvas.height !== h) { hub.renderCanvas.height = h; holding = true; }
      hub.viewRect.set(rect);
      hub.viewBottom = Math.round(bottom);
    };
    hub.ambient = createField(hub, 0);
    hub.exhaust = createField(hub, 1);
    hub.dispose = function () {
      hub.failed = true; hub.available = hub.pipelinesReady = false;
      hub.ambient.dispose(); hub.exhaust.dispose();
      for (var name in images) images[name].texture.destroy();
      if (hub.mask) hub.mask.texture.destroy();
      quads.forEach(function (q) { q.buffer.destroy(); });
      images = {}; quads = []; maskParts = []; hub.mask = null;
      if (hub.renderCanvas && hub.renderCanvas.parentNode) hub.renderCanvas.parentNode.removeChild(hub.renderCanvas);
    };

    // Borrow the water's device. This engine never asks for its own.
    var liquid = opts.liquid;
    hub.readyPromise = Promise.resolve(opts.device || (liquid && liquid.readyPromise)).then(function () {
      if (hub.failed) return false;
      return start(opts.device || (liquid && liquid.available && liquid.device));
    }).catch(function (error) {
      hub.failed = true; hub.available = false;
      try { console.log('SmokeWGPU: using the WebGL smoke (' + ((error && error.message) || error) + ')'); } catch (_) {}
      return false;
    });
    return hub;
  }

  window.SmokeWGPU = { create: create, version: 2 };
})();
