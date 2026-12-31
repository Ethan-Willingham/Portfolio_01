// Shared inlet and fluid controls for Water, Smoke and Slime and the mine.
(function(root){
  'use strict';
  // A flowing inlet releases parcels throughout elapsed simulation time.
  // Stagger both their crossing times and their positions across the mouth;
  // spawning an entire horizontal row at once makes falling water a ladder.
  // The short ballistic inlet segment fills the distance travelled this tick.
  // All subsequent motion, breakup and splashes belong to the native solver.
  function pour(source, h, rate, radius, vx, vy, capacity, g, TILE, tileAt, addLiquidParticle) {
    if (!(h > 0)) return 0;
    var fraction = source.acc || 0;
    var total = fraction + rate * h;
    var n = Math.min(Math.floor(total), Math.max(0, capacity));
    source.acc = total - Math.floor(total);
    source.age = (source.age || 0) + h;
    var speed = Math.max(40, Math.hypot(vx, vy));
    var length = Math.hypot(vx, vy) || 1;
    var acrossX = vy / length, acrossY = -vx / length;
    if (!vx && !vy) { acrossX = 1; acrossY = 0; }
    // At rest spacing, one parcel occupies 1.25 squared world pixels.
    // Match mouth width to throughput so the inlet starts as cohesive water.
    var width = Math.min(radius * 2, rate * 1.5625 / speed);
    var admitted = 0;
    for (var i = 0; i < n; i++) {
      var age = Math.max(0, h - (i + 1 - fraction) / rate);
      source.phase = ((source.phase || 0) + 0.61803398875) % 1;
      var across = (source.phase - 0.5) * width;
      var ripple = Math.sin((source.age - age) * 13) * width * 0.055;
      var x = source.x + acrossX * (across + ripple) + vx * age;
      var y = source.y + acrossY * (across + ripple) + vy * age + g * age * age * 0.5;
      // Sweep the inlet segment as well: a thin user-drawn wall must block it.
      var steps = Math.max(1, Math.ceil((speed * age + g * age * age * 0.5) / (TILE * 0.4)));
      var blocked = false;
      for (var s = 0; tileAt && s <= steps; s++) {
        var t = age * s / steps;
        if (tileAt(Math.floor((source.y + acrossY * (across + ripple) + vy * t + g * t * t * 0.5) / TILE),
          Math.floor((source.x + acrossX * (across + ripple) + vx * t) / TILE)) !== null) { blocked = true; break; }
      }
      if (blocked) continue;
      addLiquidParticle('water', x, y, vx + acrossX * ripple * 2, vy + g * age + acrossY * ripple * 2, 0);
      admitted++;
    }
    return admitted;
  }
  function applyWaterFeel(liquidWGPU,waterFeel,waterCalmT) {
    var t = Math.max(0, Math.min(1, waterFeel));
    // v4.6: one material, two simultaneous energy scales. Global time,
    // pressure, and rendering stay fixed. The relative stage reaches thin
    // two-neighbour sheets; the tail stage removes shared body-water momentum
    // only after it slows. A quadratic response makes the endpoint visibly
    // calm without crushing the useful middle of the control. Density gating
    // keeps separated spray raw even when its ballistic arc reaches the apex.
    var calm = 1 - t;
    var calm2 = calm * calm;
    // v4.8: CALM scales ONLY the kernel's two-stage sub-25 px/s rest
    // brake, capped under the 0.5 sleep latch; it is the one sink that
    // drains the shallow-band breathing orbit. v4.9: the slider sets the
    // REST-STATE targets; waterLivelinessTick blends CALM / TURB_VISC /
    // FLOOR_REACH between these and a lively floor by real water
    // activity, so a pouring stream lands raw while rest still grinds
    // still.
    var waterCalmFull = Math.min(0.48, 0.26 + 0.30 * calm);
    // v4.16: CALM is a pure strength scale; locality comes from the
    // engine's per-cell calm field (CALM_LOCAL), so a distant pool's
    // liveliness cannot release this one's brake.
    liquidWGPU.setSimParam('CALM', waterCalmFull);
    liquidWGPU.setSimParam('CALM_LOCAL', 1);
    // v4.17: REACH_FLOOR is the OPEN-water reach cap (the confinement
    // gate's slick floor), not a blend endpoint; see TUNING.md v26.64.
    liquidWGPU.setSimParam('REACH_FLOOR', 0.15);
    liquidWGPU.setSimParam('DAMPING', 1);
    liquidWGPU.setSimParam('WATER_MOTION_SCALE', 1);
    liquidWGPU.setSimParam('AIR_DRAG', 0.996);
    liquidWGPU.setSimParam('QUIET_VISC', 0.018 + 0.04 * calm2);
    liquidWGPU.setSimParam('QUIET_SPEED', 36 + 34 * calm2);
    liquidWGPU.setSimParam('QUIET_SHEAR', 9 + 11 * calm2);
    liquidWGPU.setSimParam('QUIET_DRAG', 0.0012 + 0.0098 * calm2);
    // v4.7: the eddy exchange + floor boundary layer carry the felt range
    // now (docs/game/TUNING.md v26.54). The 42 percent landing point maps
    // to the probe-verified 0.02 / 0.4 / 60 / 1.0 set: a drip's bore dies
    // instead of crossing the puddle, a stirred tank calms in about ten
    // seconds, and splash peaks measure unchanged. The slider keeps real
    // authority: calm strengthens all three, lively relaxes them.
    liquidWGPU.setSimParam('GRID_VISC', 0.012 + 0.016 * calm);
    var waterTurbFull = 0.25 + 0.26 * calm;
    var waterReachFull = Math.min(1, 0.72 + 0.48 * calm);
    liquidWGPU.setSimParam('TURB_VISC', 0.12 + (waterTurbFull - 0.12) * waterCalmT);
    liquidWGPU.setSimParam('TURB_REF', 60);
    liquidWGPU.setSimParam('FLOOR_REACH', 0.45 + (waterReachFull - 0.45) * waterCalmT);
    liquidWGPU.setSimParam('KNEE_W', 0.10 + 0.05 * calm);   // v4.8 EOS knee hinge
    liquidWGPU.setSimParam('REACH_VY', 1);
    return {calm:waterCalmFull,turb:waterTurbFull,reach:waterReachFull};
  }
  root.WSSWaterFeed={machineRate:1800,pour:pour,applyWaterFeel:applyWaterFeel};
})(typeof window==='undefined'?globalThis:window);
