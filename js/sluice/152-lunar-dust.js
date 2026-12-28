  // Touchdown in vacuum. The jets first rake out a low sheet of powder.
  // The last braking pulse and the tracks kick grains into longer arcs.
  // Sample each flight from the landing clock so a skipped frame, pause or
  // camera cut never changes where a stone falls. No persistent particles.
  function drawLunarWash(x,y,t,scale) {
    if (t <= -0.73 || t >= 1.6 || PERF_DISABLE_ROCKET || !rocketTune.enabled || !rocketTune.wash_enabled) return;
    var quiet = combatReduceMotion || (window.SluiceOptions && window.SluiceOptions.lowFlash);
    var gravity = 760/6; // same as lunarDrive
    var dust = lunarTones[1];
    var grain = Math.max(0.45,1/Math.max(0.8,scale));
    var burn = lunarEase((t+0.73)/0.55)*lunarEase((0.16-t)/0.22);
    // Ease the last few arcs out beneath an immediate player takeoff.
    var overlap = t > 0 && lunar.rig.wash ? lunarEase(t / 0.38) : 0;
    var alpha = ctx.globalAlpha * (1 - 0.62 * overlap) * Math.min(1, rocketTune.wash_alpha / 0.216);
    ctx.save();
    ctx.translate(x,y);

    // Reflected light on the upper few pixels of the ledge. Keep the
    // contact patch narrow enough for the tread shadows to read over it.
    if (burn > 0 && rocketTune.wash_impact_enabled) {
      ctx.save();
      ctx.globalAlpha = alpha*burn*(quiet ? 0.14 : 0.36);
      ctx.scale(14+20*burn,2+2*burn);
      var light = ctx.createRadialGradient(0,0,0,0,0,1);
      light.addColorStop(0,'#effcff');
      light.addColorStop(0.32,'#a7edffdc');
      light.addColorStop(1,'#709ff500');
      ctx.fillStyle = light;
      ctx.fillRect(-1,-1,2,2);
      ctx.restore();
    }
    if (combatReduceMotion) { ctx.restore(); return; }

    for (var side = -1; side <= 1; side += 2) {
      // Neighbouring grains leave together. The faster, shallower layer
      // overtakes each crest and folds back to the ground ahead of it.
      for (var i = 0; i < 112; i++) {
        var wave = Math.floor(i/7);
        var chip = i >= 105;
        var kick = wave >= 12;
        var a = tileHash01(i,side,41), b = tileHash01(i,side,42);
        var launch = kick ? -0.03+0.11*a : -0.71+0.059*wave+0.045*a;
        var age = t-launch;
        if (age <= 0) continue;
        var power = kick ? 1 : 0.37+0.63*lunarEase((launch+0.7)/0.56);
        var angle = tileHash01(wave,side,75);
        var lift = chip ? 30+44*b : power*(11+27*angle+16*b);
        var flight = 2*lift/gravity;
        var bounce = chip ? 0.32 : 0.19;
        var end = flight*(1+bounce);
        if (age >= end) continue;
        var speed = chip ? 14+50*a : (74+53*(1-angle)+40*a)*power;
        var hop = Math.max(0,age-flight);
        var height = gravity*0.5*(hop ? hop*(flight*bounce-hop) : age*(flight-age));
        var run = (kick ? 10 : 6) + 4*b + speed*(age-0.59*hop);
        var px = run*side, py = -height;
        var fade = Math.min(1,age*42,(end-age)*9,(1.6-t)*5);
        var lit = burn*Math.max(0,1-run/55);
        var seed = tileHash01(i,side,83);
        if (chip) {
          // A few tumbling angular clasts with a silver upper facet. Their
          // narrow contact shadows pull away during the first high arc.
          var size = 0.95+0.92*seed;
          ctx.globalAlpha = alpha*fade*0.43/(1+height*0.28);
          ctx.fillStyle = dust[0];
          ctx.fillRect(px-size*0.6,0,1.7*size,grain);
          ctx.globalAlpha = alpha*fade*0.88;
          ctx.fillStyle = dust[1];
          ctx.fillRect(px-size/2,py-size,size,size);
          ctx.fillStyle = lit > 0.18 ? '#caf8ff' : dust[5];
          var facet = size*(0.58+0.3*Math.cos(age*(9+20*a)));
          ctx.fillRect(px-size/2,py-size,facet,Math.max(grain,size*0.4));
        } else {
          // A short trail of fines breaks into single motes at the apex.
          var width = grain*(1+seed*0.7);
          ctx.globalAlpha = alpha*fade*power*(0.39+0.38*b);
          ctx.fillStyle = lit > 0.26 ? '#d0f6ff' : dust[seed < 0.24 ? 4 : seed < 0.67 ? 5 : 6];
          ctx.fillRect(px-width/2,py-grain,width,grain);
          if (!quiet && !hop && height < 8) {
            var lag = Math.min(age,0.012+0.02*seed);
            ctx.globalAlpha *= 0.42;
            ctx.fillRect(px-side*speed*lag,-gravity*0.5*(age-lag)*(flight-age+lag)-grain,side*speed*lag,grain);
          }
        }
      }
    }
    ctx.restore();
  }
