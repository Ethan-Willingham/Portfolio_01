  /* ---- Fire room: bounded coal bodies and local heat, independent of the UI ---- */
  var HEARTH_STEP = 1 / 120, HEARTH_CAP = 32;
  var hearthBeds = { boiler: hearthMakeBed(false), forge: hearthMakeBed(true) };

  function hearthMakeBed(pilot) {
    return { chunks: [], sparks: [], ash: [], pilot: !!pilot, nextId: 1, time: 0,
      heat: 0, power: 0, thermalKW: 0, fuelSeconds: 0, air: 0, pressure: 0, impact: 0, bank: 0, sparkId: 0, burnClock: 0, ashLoad: 0, contacts: {} };
  }
  function hearthNumber(value, fallback, lo, hi) {
    return typeof value === 'number' && isFinite(value) ? Math.max(lo, Math.min(hi, value)) : fallback;
  }
  function hearthSeed(id) {
    var n = Math.sin(id * 127.1 + 311.7) * 43758.5453123;
    return n - Math.floor(n);
  }
  function hearthAddChunk(kind, x, y, material) {
    var bed = hearthBeds[kind];
    if (!bed || bed.chunks.length >= HEARTH_CAP) return null;
    var b = hearthCreateChunk(bed, bed.nextId++, x, y, material);
    bed.chunks.push(b); hearthMeasure(bed);
    return b;
  }
  function hearthCreateChunk(bed, id, x, y, material) {
    var seed = hearthSeed(id + (bed.pilot ? 193 : 0)), spec = hearthMaterial(material);
    material = Object.prototype.hasOwnProperty.call(HEARTH_MATERIALS, material) ? material : 'coal';
    var r = 29 + seed * 10;
    var b = { id: id, x: hearthNumber(x, HEARTH_WIDTH / 2, r, HEARTH_WIDTH - r),
      y: hearthNumber(y, 12, -80, HEARTH_FLOOR - r), vx: 0, vy: 0, r: r, baseR: r,
      angle: seed * Math.PI * 2, spin: 0, seed: seed,
      life: spec.life * (0.9 + seed * 0.3), fuel: spec.role === 'fuel' ? 1 : 0, heat: 0, lit: false, ash: false, held: false, lump: material === 'coal' || material === 'wood', material: material, materialData: spec };
    hearthFuelState(b); hearthMass(b); hearthWorldHull(b);
    b.shape = hearthHull(b).vertices.map(function(p){return p.slice();});
    b.dryKg = 0.018*Math.pow(b.baseR/34,2)*hearthHull(b).area/1.8*spec.density; b.fuelShare = 1; b.generation = 0; b.damage = 0;
    if (!bed.pilot) hearthContainBody(bed,b);
    return b;
  }
  function hearthRemoveChunk(kind, id) {
    var bed = hearthBeds[kind];
    if (!bed) return null;
    for (var i = 0; i < bed.chunks.length; i++) {
      if (bed.chunks[i].id !== id) continue;
      var b = bed.chunks.splice(i, 1)[0];
      b.held = false; hearthMeasure(bed); return b;
    }
    return null;
  }
  function hearthSparks(bed, x, y, count, strength) {
    var lift = hearthBlast(bed);
    for (var i = 0; i < count && bed.sparks.length < 64; i++) {
      var seed = hearthSeed(++bed.sparkId + 911);
      bed.sparks.push({ x: x, y: y, vx: (seed - 0.5) * 120 * strength * (1 + lift),
        vy: -(45 + hearthSeed(bed.sparkId + 77) * 115) * strength * (1 + 2.5 * lift),
        t: 0, life: 0.35 + seed * 0.7, r: (0.7 + seed * 1.1) * (1 + 2.6 * lift), heat: 1, seed: seed });
    }
  }
  function hearthLightChunk(bed, b) {
    if (hearthMaterial(b.material).role !== 'fuel' || b.ash || b.fuel <= 0 || b.held || b.lit) return false;
    hearthFuelState(b);
    hearthCpuThermalState(b);
    var priorSkin = b.heat, priorCore = b.core;
    b.lit = true; b.heat = Math.max(b.heat, 0.72); b.core = Math.max(b.core, 0.32);
    b.thermalSolidKJ += b.dryKg * 1200 * ((b.heat-priorSkin)*0.16*0.8 + (b.core-priorCore)*0.84*0.8);
    if (typeof hearthFireIgnite === 'function') hearthFireIgnite(bed, b);
    hearthSparks(bed, b.x, b.y - b.r * 0.6, 9, 1);
    return true;
  }
  function hearthIgniteAt(kind, x, y, impulse, hitBody) {
    var bed = hearthBeds[kind], target = null, best = Infinity;
    if (!bed || !isFinite(x) || !isFinite(y) || !(impulse > 0.15)) return false;
    if (hitBody) return bed.chunks.indexOf(hitBody) >= 0 && hearthInside(hitBody, x, y, 2) ? hearthLightChunk(bed, hitBody) : false;
    for (var i = 0; i < bed.chunks.length; i++) {
      var b = bed.chunks[i];
      if (b.held || b.ash || b.lit || b.fuel <= 0) continue;
      hearthWorldHull(b);
      var gap = Math.max(0, Math.hypot(b.x - x, b.y - y) - b.r);
      if (gap <= 12 && gap < best && hearthInside(b, x, y, 12)) { best = gap; target = b; }
    }
    return target ? hearthLightChunk(bed, target) : false;
  }
  function hearthIgnite(kind) {
    var bed = hearthBeds[kind], target = null;
    if (!bed) return false;
    for (var i = 0; i < bed.chunks.length; i++) {
      var b = bed.chunks[i];
      if (b.held || b.ash || b.lit || b.fuel <= 0) continue;
      // Light the exposed crown near the middle. Burying a finite ignition
      // assist under a cold, wet pile quenches it before a flame can escape.
      if (!target || b.y + Math.abs(b.x - HEARTH_WIDTH / 2) * 0.6 < target.y + Math.abs(target.x - HEARTH_WIDTH / 2) * 0.6) target = b;
    }
    if (!target) return false;
    hearthLightChunk(bed, target);
    // The lighting interaction represents a small starter pocket, not the
    // energy of one literal spark. It heats at most three nearby pieces once;
    // all subsequent flame, spreading and burnout spend their real reservoirs.
    var nearby = bed.chunks.filter(function(b){return b !== target && !b.held && !b.ash && !b.lit && b.fuel > 0 && Math.hypot(b.x-target.x,b.y-target.y)<90;});
    nearby.sort(function(a,b){return Math.hypot(a.x-target.x,a.y-target.y)-Math.hypot(b.x-target.x,b.y-target.y);});
    for (var j = 0; j < Math.min(2,nearby.length); j++) hearthLightChunk(bed,nearby[j]);
    return true;
  }
  // The inlet fills quickly. Successive compressions keep building pressure
  // behind it, even when the ordinary draft is already at full flow.
  function hearthPushAir(bed, amount) {
    bed.air = Math.min(1, bed.air + amount);
    if (!bed.pilot) bed.pressure = Math.min(1, bed.pressure + amount * 0.5);
  }
  function hearthBlast(bed) {
    if (!bed.pressure) return 0;
    var damper = typeof hearthFireDamper === 'number' ? hearthFireDamper : 1;
    return bed.pressure * bed.pressure * damper * (1 - 0.8 * bed.ashLoad);
  }
  function hearthPump(kind) {
    var bed = hearthBeds[kind];
    if (!bed) return false;
    hearthPushAir(bed, 0.48);
    for (var i = 0; i < bed.chunks.length; i++) {
      var b = bed.chunks[i];
      if (b.lit && !b.held) hearthSparks(bed, b.x, b.y - b.r, 3, 1.2);
    }
    return true;
  }
  function hearthMeasure(bed) {
    var fuel = 0, output = 0, thermal = 0;
    for (var i = 0; i < bed.chunks.length; i++) {
      var b = bed.chunks[i];
      if (!b.held) thermal += b.thermalKW || 0;
      fuel += b.fuel * b.life * (b.fuelShare || 1);
      if (b.lit && !b.held) output += b.reaction * Math.min(1, b.fuel * 16) * (b.fuelShare || 1);
    }
    bed.fuelSeconds = fuel;
    bed.thermalKW = typeof hearthFireOwns === 'function' && hearthFireOwns(bed) ? Math.max(0, hearthFireGPU.outputKW) : thermal;
    // The forge concentrates one piece under the work. The wide boiler grate
    // needs three pieces for full output, or fewer with steady bellows work.
    bed.power = typeof hearthFireOwns === 'function' && hearthFireOwns(bed) ? Math.min(1, Math.max(0, hearthFireGPU.outputKW / 2.0)) :
      Math.min(1, output * (bed.pilot ? 0.80 + bed.air * 0.35 : 0.39 + bed.air * 0.19));
  }
  function hearthStepBed(bed) {
    var h = HEARTH_STEP, bodies = bed.chunks, i, b;
    bed.sweep = Math.max(0,(bed.sweep||0)-h);
    bed.time += h; bed.air *= Math.exp(-h / 2.7); bed.impact *= Math.exp(-h * 7);
    if (bed.pressure > 0) {
      bed.pressure *= Math.exp(-h / 1.45);
      if (bed.pressure < 0.001) bed.pressure = 0;
    }
    for (i = 0; i < bodies.length; i++) {
      b = bodies[i];
      if (b.held) continue;
      b.vx = hearthNumber(b.vx, 0, -600, 600) * 0.9998;
      b.vy = hearthNumber(b.vy, 0, -600, 600) + 520 * h;
      b.spin = hearthNumber(b.spin, 0, -18, 18) * 0.9995;
      b.x += b.vx * h; b.y += b.vy * h; b.angle += b.spin * h;
    }
    if (bodies.length) hearthSolve(bed);
    // Chemistry runs at 30 Hz, on the same fixed clock as the 120 Hz contacts.
    bed.burnClock++;
    if (bed.burnClock >= 4) {
      if (typeof hearthFireOwns === 'function' && hearthFireOwns(bed)) hearthFireSyncBodies(bed, h * 4);
      else hearthBurnStep(bed, h * 4);
      hearthFractureStep(bed,h*4);
      bed.burnClock = 0;
    }
    hearthAshStep(bed,h);
    hearthMeasure(bed);
    bed.heat += (bed.power - bed.heat) * (1 - Math.exp(-h / (bed.power > bed.heat ? 2.6 : 9)));
    for (i = bed.sparks.length - 1; i >= 0; i--) {
      var s = bed.sparks[i];
      s.t += h;
      if (s.t >= s.life) { bed.sparks.splice(i, 1); continue; }
      s.vx *= 0.993; s.vy -= 12 * h;
      s.x += s.vx * h; s.y += s.vy * h; s.heat = 1 - s.t / s.life;
    }
  }
  function hearthTick(dt) {
    if (typeof dt !== 'number' || !isFinite(dt) || dt <= 0) return;
    // A suspended tab never retroactively burns its fuel or tunnels through a wall.
    dt = Math.min(dt, 0.25);
    var kinds = ['boiler', 'forge'];
    for (var k = 0; k < kinds.length; k++) {
      var bed = hearthBeds[kinds[k]];
      bed.bank = Math.min(0.25, bed.bank + dt);
      while (bed.bank + 1e-10 >= HEARTH_STEP) {
        hearthStepBed(bed); bed.bank = Math.max(0, bed.bank - HEARTH_STEP);
      }
    }
  }
  function hearthSave() {
    var result = { version: 7 }, kinds = ['boiler', 'forge'];
    for (var k = 0; k < kinds.length; k++) {
      var bed = hearthBeds[kinds[k]], chunks = [];
      for (var i = 0; i < bed.chunks.length; i++) {
        var b = bed.chunks[i];
        chunks.push({ id: b.id, x: b.x, y: b.y, vx: b.held ? 0 : b.vx, vy: b.held ? 0 : b.vy,
          r: b.r, baseR: b.baseR, angle: b.angle, spin: b.held ? 0 : b.spin, seed: b.seed,
          shape: b.shape || null, massRef: b.massRef, dryKg: b.dryKg, fuelShare: b.fuelShare,
          generation: b.generation || 0, damage: b.damage || 0, fractureWait: b.fractureWait || 0,
          thermalSolidKJ: b.thermalSolidKJ == null ? null : b.thermalSolidKJ, thermalGasKJ: b.thermalGasKJ == null ? null : b.thermalGasKJ,
          life: b.life, fuel: b.fuel, heat: b.heat, lit: b.lit, ignitionPending: b.ignitionPending === true, ash: b.ash, material: b.material || 'coal',
          surfaceKelvin: b.surfaceKelvin || 300 + b.heat * 1200, coreKelvin: b.coreKelvin || 300 + b.core * 1200, volatile: b.volatile, carbon: b.carbon, moisture: b.moisture, core: b.core, oxygen: b.oxygen,
          flame: b.flame, smoke: b.smoke, steam: b.steam, reaction: b.reaction, coating: b.coating, stage: b.stage, devSupplied: b.devSupplied === true });
      }
      result[kinds[k]] = { width: kinds[k] === 'boiler' ? HEARTH_WIDTH : 320, chunks: chunks, nextId: bed.nextId, time: bed.time,
        heat: bed.heat, air: bed.air, burnClock: bed.burnClock, ashLoad: bed.ashLoad,
        ash: bed.ash.map(function(g){return Object.assign({},g);}) };
      if (!bed.pilot) result.boiler.pressure = bed.pressure;
    }
    return result;
  }
  function hearthRestore(data) {
    hearthReset();
    if (!data || typeof data !== 'object') return false;
    var kinds = ['boiler', 'forge'], restored = false;
    for (var k = 0; k < kinds.length; k++) {
      var src = data[kinds[k]], bed = hearthBeds[kinds[k]];
      if (!src || typeof src !== 'object' || !Array.isArray(src.chunks)) continue;
      restored = true;
      // Recenter the old grate as one unit, preserving all relative contacts.
      // The retired forge stays byte-for-byte at its saved positions.
      var shift = kinds[k] === 'boiler' ? (HEARTH_WIDTH - hearthNumber(src.width, 320, 160, HEARTH_WIDTH)) / 2 : 0;
      bed.time = hearthNumber(src.time, 0, 0, 1e9);
      bed.heat = hearthNumber(src.heat, 0, 0, 1); bed.air = hearthNumber(src.air, 0, 0, 1);
      if (!bed.pilot) bed.pressure = hearthNumber(src.pressure, 0, 0, 1);
      bed.burnClock = Math.floor(hearthNumber(src.burnClock, 0, 0, 3));
      bed.ashLoad = hearthNumber(src.ashLoad, 0, 0, 0.92);
      var used = {};
      for (var i = 0; i < Math.min(data.version>=4 ? HEARTH_FRAGMENT_CAP : HEARTH_CAP, src.chunks.length); i++) {
        var raw = src.chunks[i];
        if (!raw || typeof raw !== 'object') continue;
        // Restore fragment capacity without opening additional fresh-fuel slots.
        var parked = bed.chunks; if(parked.length>=HEARTH_CAP)bed.chunks=[];
        var b = hearthAddChunk(kinds[k], raw.x, raw.y, raw.material);
        if(bed.chunks!==parked){bed.chunks=parked;bed.chunks.push(b);}
        var id = Math.floor(hearthNumber(raw.id, b.id, 1, 1e9));
        while (used[id]) id++;
        used[id] = true; b.id = id; bed.nextId = Math.max(bed.nextId, id + 1);
        b.seed = hearthNumber(raw.seed, b.seed, 0, 1);
        // Keep old paid fuel/lifetime and existing positions. Older small lumps
        // retain their size; newly mined coal uses the larger hulls.
        b.baseR = hearthNumber(raw.baseR, hearthNumber(raw.r, b.r, 13, 39), data.version>=4?3:13, data.version>=4?80:39);
        b.r = hearthNumber(raw.r, b.baseR, b.baseR * 0.4, b.baseR);
        b.x = hearthNumber(raw.x, 160, -40, HEARTH_WIDTH + 40) + shift;
        b.y = hearthNumber(raw.y, 12, -320, 250);
        b.vx = hearthNumber(raw.vx, 0, -600, 600); b.vy = hearthNumber(raw.vy, 0, -600, 600);
        b.angle = hearthNumber(raw.angle, 0, -1e6, 1e6); b.spin = hearthNumber(raw.spin, 0, -18, 18);
        b.life = hearthNumber(raw.life, hearthMaterial(b.material).life * (0.9 + b.seed * 0.3), 10, 240);
        b.fuel = hearthMaterial(b.material).role === 'additive' ? 0 : hearthNumber(raw.fuel, 1, 0, 1); b.heat = hearthNumber(raw.heat, 0, 0, 1);
        b.ash = hearthMaterial(b.material).role === 'fuel' && (raw.ash === true || b.fuel <= 0);
        if (b.ash) b.fuel = 0;
        b.lit = raw.lit === true && !b.ash && b.fuel > 0;
        b.ignitionPending = b.restoreIgnition = raw.ignitionPending === true && b.lit;
        b.held = false; b.devSupplied = raw.devSupplied === true;
        b.dryKg = hearthNumber(raw.dryKg,0.018*Math.pow(b.baseR/34,2),0.000001,0.1);
        b.fuelShare = hearthNumber(raw.fuelShare,1,0.00001,1);
        b.thermalSolidKJ = raw.thermalSolidKJ == null ? null : hearthNumber(raw.thermalSolidKJ,0,0,10000);
        b.thermalGasKJ = raw.thermalGasKJ == null ? null : hearthNumber(raw.thermalGasKJ,0,0,10000);
        b.generation = Math.floor(hearthNumber(raw.generation,0,0,2)); b.damage = hearthNumber(raw.damage,0,0,1);
        b.fractureWait = hearthNumber(raw.fractureWait,0,0,2);
        // Saves without an explicit polygon retain their original rock hull.
        b.shape = null; b.lump = false;
        if(data.version>=4 && Array.isArray(raw.shape) && raw.shape.length>=3 && raw.shape.length<=16 &&
          raw.shape.every(function(p){return Array.isArray(p)&&p.length===2&&p.every(function(v){return typeof v==='number'&&isFinite(v)&&Math.abs(v)<=1.01;});})) {
          var poly=hearthPolygon(raw.shape),convex=poly.area>0.01;
          for(var v=0;v<raw.shape.length;v++){var a=raw.shape[v],q=raw.shape[(v+1)%raw.shape.length],c=raw.shape[(v+2)%raw.shape.length];if(Math.hypot(q[0]-a[0],q[1]-a[1])<1e-5 || (q[0]-a[0])*(c[1]-q[1])-(q[1]-a[1])*(c[0]-q[0]) < -1e-8)convex=false;}
          if(convex)b.shape=raw.shape.map(function(p){return p.slice();});
        }
        b.massRef = hearthNumber(raw.massRef,0,0,10);
        b.volatile = null; hearthFuelState(b);
        if (data.version >= 2) {
          b.volatile = hearthNumber(raw.volatile, b.volatile, 0, Math.min(hearthMaterial(b.material).volatile, b.fuel));
          b.carbon = hearthNumber(raw.carbon, b.fuel - b.volatile, 0, 1);
          if (Math.abs(b.carbon + b.volatile - b.fuel) > 1e-10) b.carbon = b.fuel - b.volatile;
          b.moisture = hearthNumber(raw.moisture, b.moisture, 0, 0.1);
          b.core = hearthNumber(raw.core, b.core, 0, 1);
          if (data.version >= 3) {
            b.surfaceKelvin = hearthNumber(raw.surfaceKelvin, 300 + b.heat * 1200, 300, 6000);
            b.coreKelvin = hearthNumber(raw.coreKelvin, 300 + b.core * 1200, 300, 6000);
            b.moisture = hearthNumber(raw.moisture, b.moisture, 0, 64);
          }
          b.oxygen = hearthNumber(raw.oxygen, 1, 0, 1.25);
          b.flame = hearthNumber(raw.flame, 0, 0, 1); b.smoke = hearthNumber(raw.smoke, 0, 0, 1);
          b.steam = hearthNumber(raw.steam, 0, 0, 1); b.reaction = hearthNumber(raw.reaction, 0, 0, 1.5);
          b.coating = hearthNumber(raw.coating, b.coating, 0, 1);
          var stages = ['cold', 'kindling', 'drying', 'warming', 'smoldering', 'flaming', 'coke', 'embers', 'cooling ash', 'ash', 'hot additive', 'additive'];
          if (stages.indexOf(raw.stage) >= 0) b.stage = raw.stage;
        }
        if (hearthMaterial(b.material).role === 'additive') {
          b.flame = b.smoke = b.reaction = 0;
          b.stage = b.heat > 0.25 ? 'hot additive' : 'additive';
        }
        hearthHullCache.delete(b); hearthMass(b); hearthWorldHull(b);
        if (!bed.pilot) hearthContainBody(bed,b);
      }
      if(data.version>=4 && Array.isArray(src.ash)) for(var a=0;a<Math.min(HEARTH_ASH_CAP,src.ash.length);a++){
        var g=src.ash[a];if(!g || typeof g!=='object')continue;
        var grain = {x:hearthNumber(g.x,160,-40,HEARTH_WIDTH+40) + shift,y:hearthNumber(g.y,HEARTH_FLOOR-2,-320,HEARTH_FLOOR),vx:hearthNumber(g.vx,0,-600,600),vy:hearthNumber(g.vy,0,-600,600),kg:hearthNumber(g.kg,0.0001,0.000001,0.5),heat:hearthNumber(g.heat,0,0,1),seed:hearthNumber(g.seed,0,0,1)};
        if (!bed.pilot) hearthContainAsh(bed,grain,Math.max(1.3,Math.sqrt(grain.kg/0.00008)));
        bed.ash.push(grain);
      }
      var nextId = bed.chunks.reduce(function(n,b){return Math.max(n,b.id+1);},1);
      bed.nextId = Math.max(nextId, Math.floor(hearthNumber(src.nextId, nextId, 1, 1e9)));
      hearthMeasure(bed);
    }
    return restored;
  }
  function hearthReset() {
    if (typeof hearthFireGPU !== 'undefined' && hearthFireGPU && hearthFireGPU.available) hearthFireGPU.reset();
    hearthBeds.boiler = hearthMakeBed(false); hearthBeds.forge = hearthMakeBed(true);
    if (typeof hearthFireBed !== 'undefined') hearthFireBed = hearthBeds.boiler;
  }
