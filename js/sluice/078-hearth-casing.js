  // Shared foundry ironwork: curved refractory bowl, cast rim and ash drawer.
  function hearthChamfer(c, x, y, w, h, cut) {
    c.beginPath(); c.moveTo(x + cut, y); c.lineTo(x + w - cut, y);
    c.lineTo(x + w, y + cut); c.lineTo(x + w, y + h - cut);
    c.lineTo(x + w - cut, y + h); c.lineTo(x + cut, y + h);
    c.lineTo(x, y + h - cut); c.lineTo(x, y + cut); c.closePath();
  }
  function hearthIronBolt(c, x, y, radius) {
    c.fillStyle = BLD.outline; c.beginPath(); c.arc(x, y, radius + 1, 0, Math.PI * 2); c.fill();
    c.fillStyle = BLD.metalBase; c.beginPath(); c.arc(x, y - 0.5, radius, 0, Math.PI * 2); c.fill();
    c.strokeStyle = BLD.metalLight; c.lineWidth = 0.8;
    c.beginPath(); c.moveTo(x - radius * 0.6, y - radius * 0.5); c.lineTo(x + radius * 0.4, y - radius * 0.5); c.stroke();
    c.strokeStyle = BLD.outline;
    c.beginPath(); c.moveTo(x - radius * 0.5, y + radius * 0.4); c.lineTo(x + radius * 0.5, y - radius * 0.4); c.stroke();
  }
  // Round the two shoulders into the door arch while keeping the hanging
  // baffle. This contour drives fuel, sparks, the cast surround and GPU mask.
  function hearthCasingProfile(box, integrated) {
    var physical = integrated ? hearthDefaultProfile.slice(4) : HEARTH_CHAMBER_PROFILE;
    var sides = [], roof = [];
    function point(x, y) {
      return [box.x + x * box.w / HEARTH_WIDTH, box.y + (y - HEARTH_TOP) * box.h / HEARTH_HEIGHT];
    }
    for (var i = 0; i < physical.length; i++) sides.push(point(physical[i][0], physical[i][1]));
    for (var i = physical.length - 1; i >= 0; i--) sides.push(point(HEARTH_WIDTH - physical[i][0], physical[i][1]));
    var left = physical[0][0], top = integrated ? HEARTH_FIRE_BOUNDS.y : HEARTH_TOP;
    for (var n = 0; n <= 48; n++) {
      var u = n / 48, x = HEARTH_WIDTH - left - (HEARTH_WIDTH - 2 * left) * u;
      var corner = Math.max(0, 1 - Math.min(x - left, HEARTH_WIDTH - left - x) / 148);
      var drop = (physical[0][1] - top) * (1 - Math.sqrt(Math.max(0, 1 - corner * corner)));
      roof.push(point(x, top + drop + (integrated ? 12 * Math.pow(Math.sin(u * Math.PI), 4) : 0)));
    }
    return { sides: sides, roof: roof, ceiling: point(0,top)[1] };
  }
  function hearthCasingPath(c, profile, closed) {
    var points = profile.sides;
    c.beginPath(); c.moveTo(points[0][0], points[0][1]);
    for (var i = 1; i < points.length; i++) c.lineTo(points[i][0], points[i][1]);
    if (closed) {
      for (var i = 0; i < profile.roof.length; i++) c.lineTo(profile.roof[i][0], profile.roof[i][1]);
      c.closePath();
    }
  }
  // A single recessed lip follows the actual chamber, with no second door frame.
  function hearthDrawCasing(c, box, bed, hover, integrated) {
    var profile = hearthCasingProfile(box, integrated);
    if (integrated) {
      c.save(); hearthCasingPath(c, profile, true);
      c.lineJoin = 'round'; c.lineWidth = 5 * box.drum.sy;
      c.strokeStyle = '#131218'; c.stroke(); c.restore();
    }
    hearthDrawFirebox(c, bed, box.x, box.y, box.w, box.h, hearthToolTime, { profile: profile });
    if (!integrated) return;
    var heat = Math.min(1, bed.heat * 1.6);
    if (heat > 0 || hover) {
      c.save(); c.lineJoin = 'round';
      hearthCasingPath(c,profile,true);
      c.lineWidth = (hover ? 2 : 1.5) * box.drum.sy;
      if (hover) c.strokeStyle = '#ffdb8c';
      else {
        var r=box.bowl, edge=c.createLinearGradient(0,r.y,0,r.y+r.h);
        edge.addColorStop(0,hearthArtColor('#ee5a20',heat*.06));
        edge.addColorStop(.7,hearthArtColor('#ff7026',heat*.26));
        edge.addColorStop(1,hearthArtColor('#ff9238',heat*.64));
        c.strokeStyle=edge;
      }
      c.stroke(); c.restore();
    }
  }
