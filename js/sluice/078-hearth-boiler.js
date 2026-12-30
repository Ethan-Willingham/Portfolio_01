  // The upper pipe carries the fire's output. A hairpin at the far
  // shoulder sends the cooler return to a louvred wall flue.
  var hearthPipeCache = null;
  function hearthDrawBoiler(c, L) {
    var drum = L.box.drum, F = BATH_FLOORS[0], curve = bathTubCurve(F, F.tubs[0]);
    var s = Math.max(0.18, Math.min(1.65, worldScale, (L.controls.y - L.station.y - 9) / 53));
    var gas = bathThermal.flue, end = drum.x + 223*drum.sx;
    var lid = drum.y + 23*drum.sy, width = curve.x1 - curve.x0;
    // The bath camera is normally stationary. Reuse normals and screen
    // positions across the metal, glow and strap passes and later frames.
    var key = [cam.x,cam.y,worldScale,s,curve.x0,curve.x1,curve.y0,curve.D].join(',');
    if (!hearthPipeCache || hearthPipeCache.key !== key) hearthPipeCache = { key:key, points:[] };
    function at(i, pass) {
      var index = pass*73+i, points = hearthPipeCache.points;
      if (points[index]) return points[index];
      var p = bathRimPoint(curve, curve.x0 + width * (0.05 + 0.90 * i / 72), 24);
      var gap = (13 + 24 * pass) * s;
      return points[index] = { x: (p.x-cam.x)*worldScale + p.nx*gap, y: (p.y-cam.y)*worldScale + p.ny*gap,
        angle: Math.atan2(-p.nx,p.ny) };
    }
    function stroke(ink, w) { c.lineWidth=w*s; c.strokeStyle=ink; c.stroke(); }
    function strap(p) {
      c.save(); c.translate(p.x,p.y); c.rotate(p.angle); c.scale(s,s);
      c.fillStyle='#130f1a'; c.fillRect(-6,-11,12,22);
      bathWash(c,-4.5,-10,9,20,['#828f8a','#c4ceae','#4f6567','#26333e','#101b28']);
      c.fillStyle='#d69755'; c.fillRect(-2,-9,2,16); c.restore();
    }
    function glow(k) { return Math.min(1, Math.sqrt(gas[k] / BATH_FLUE_CAPACITY / 520)); }
    c.save(); c.lineCap='round'; c.lineJoin='round';
    var inlet=at(0,0), out=at(0,1), turn=at(72,0), back=at(72,1);
    var portX=out.x-12*s, portY=Math.min(out.y+64*s,L.controls.y-27*s-5);
    // Cradle brackets sit behind both pipes, bolted to the masonry.
    for (var side=0;side<2;side++) {
      var foot=at(side?59:13,1);
      c.save(); c.translate(foot.x,foot.y); c.scale(side?-s:s,s);
      c.beginPath(); c.moveTo(-8,-41); c.lineTo(-8,52); c.lineTo(38,2);
      stroke('#11131c',15/s); stroke('#526065',9/s); stroke('#283440',5/s);
      bathWash(c,-20,46,24,14,['#151824','#ad7750','#65402e','#141721']);
      hearthIronBolt(c,-8,53,3.5); c.restore();
    }
    function supply() {
      // Take the hot outlet from the shoulder above the fuel, then
      // turn up the side of the boiler to the long run under the liner.
      c.moveTo(drum.x+188*drum.sx,drum.y+70*drum.sy);
      c.arcTo(drum.x+211*drum.sx,drum.y+70*drum.sy,drum.x+211*drum.sx,lid,11*drum.sy);
      c.arcTo(drum.x+211*drum.sx,lid,end,lid,11*drum.sy);
      c.lineTo(end,lid);
      c.bezierCurveTo(end+24*s,lid,inlet.x-22*s,inlet.y-22*s,inlet.x,inlet.y);
    }
    function hairpin() {
      c.bezierCurveTo(turn.x+dx,turn.y+dy,back.x+dx,back.y+dy,back.x,back.y);
    }
    function exhaust() {
      c.bezierCurveTo(out.x-23*s,out.y-22*s,portX,portY-40*s,portX,portY);
    }
    c.beginPath(); supply();
    for(var i=1;i<=72;i++){var p=at(i,0);c.lineTo(p.x,p.y);}
    var dx=Math.cos(turn.angle)*16*s, dy=Math.sin(turn.angle)*16*s;
    hairpin();
    for(i=71;i>=0;i--){p=at(i,1);c.lineTo(p.x,p.y);}
    exhaust();
    stroke('#12121a',21); stroke('#412727',17); stroke('#865039',13);
    stroke('#693c30',10); stroke('#382225',6);
    // Measure both runs once per camera layout. Each gas volume has
    // its own brightness, but the moving streaks cross seams without
    // restarting. The turn is a half circle of radius 12.
    if(!hearthPipeCache.offsets){
      var offsets=hearthPipeCache.offsets=new Float64Array(24), distance=0;
      for(var run=0;run<2;run++){
        var prev=at(run?72:0,run);
        for(i=0;i<72;i++){
          if(i%6===0)offsets[12*run+i/6]=distance;
          p=at(run?71-i:i+1,run);
          distance+=Math.hypot(p.x-prev.x,p.y-prev.y);
          prev=p;
        }
        distance+=12*Math.PI*s;
      }
    }
    // A length of pipe only lights up once hot gas reaches that volume.
    for(var k=0;k<24;k++){
      if(gas[k]<0.001)continue;
      var pass=k<12?0:1, start=pass?(24-k)*6:k*6, d=pass?-1:1;
      c.beginPath();
      if(k===0)supply();
      for(i=0;i<=6;i++){
        p=at(start+i*d,pass);
        if(i)c.lineTo(p.x,p.y);else c.moveTo(p.x,p.y);
      }
      if(k===11)hairpin();
      if(k===23)exhaust();
      var hot=glow(k);
      c.globalAlpha=hot*.11;stroke('#f06324',22);
      c.globalAlpha=hot;stroke('#af4325',8);stroke('#ea7730',4);
      // Short streaks move right on the hot pass and left on the return.
      // A cold volume never lights up ahead of the simulated heat front.
      c.globalAlpha=hot*.96;
      c.setLineDash([8*s,50*s]);
      c.lineDashOffset=hearthPipeCache.offsets[k]-bathThermal.flueTravel*29*s;
      stroke('#ffd181',3); c.setLineDash([]);
    }
    c.globalAlpha=1;
    strap({x:drum.x+211*drum.sx,y:drum.y+47*drum.sy,angle:Math.PI/2});
    strap({x:drum.x+227*drum.sx,y:lid,angle:0});
    for(i=0;i<=72;i+=12) {strap(at(i,0));strap(at(i,1));}
    // Exhaust enters the wall, away from the bath and the guests.
    c.save(); c.translate(portX,portY); c.scale(s,s);
    for(i=0;i<4;i++){
      c.fillStyle=['#130f18','#955831','#e2a762','#101923'][i];
      c.beginPath();c.arc(0,0,24-i*2.5,0,Math.PI*2);c.fill();
    }
    c.globalAlpha=glow(23)*.8;c.fillStyle='#da6130';c.fill();c.globalAlpha=1;
    for(i=-2;i<=2;i++){
      var a=15-i*i;
      bathWash(c,-a,i*6-2,a*2,4,['#97a5a1','#424d53','#20262c']);
    }
    hearthIronBolt(c,-20,0,2);hearthIronBolt(c,20,0,2);c.restore();
    c.restore();
    hearthDrawDrum(c,L,hearthBeds.boiler);
  }
