  // Cache only the stationary metalwork. The tank gauge and the native
  // water/sediment layer are drawn each frame in the same local coordinates.
  var washArt=null;
  function washRackArt(count,open) {
    var sump=washScreenY(count), ground=sump+26;
    var sheet=document.createElement('canvas');
    sheet.width=416*3; sheet.height=(ground+64)*3;
    var c=sheet.getContext('2d');
    c.scale(3,3); c.translate(8,60);
    var edge='#25323c', steel='#546676', light='#99abb4', alloy='#b7c3ca', lip='#edf2f3';
    function rect(x,y,w,h,col) {
      c.fillStyle=col; c.fillRect(x,y,w,h);
    }
    function beam(x,y,x2,y2,w) {
      var length=Math.hypot(x2-x,y2-y);
      c.save(); c.translate(x,y); c.rotate(Math.atan2(y2-y,x2-x)); c.translate(0,-w*.5);
      rect(0,0,length,w,edge);
      rect(0,1,length,w-2,steel);
      rect(0,1,length,1,light);
      rect(0,w-2,length,1,'#354450');
      c.restore();
    }
    function plate(x,y,w,h) {
      rect(x,y,w,h,edge);
      rect(x+1,y+1,w-2,h-2,steel);
      rect(x+1,y+1,w-2,1,alloy);
      rect(x+1,y+1,1,h-2,light);
    }
    function pipe(points,w) {
      c.beginPath(); c.moveTo(points[0],points[1]);
      for (var k=2;k<points.length;k+=2) c.lineTo(points[k],points[k+1]);
      c.lineJoin='round';
      c.strokeStyle=edge; c.lineWidth=w; c.stroke();
      c.strokeStyle=light; c.lineWidth=w-2; c.stroke();
      c.strokeStyle=alloy; c.lineWidth=w*.34; c.stroke();
    }

    // Steel uprights at the outer walls, with angle brackets under each
    // run. Leave both drops open so the leading edge is easy to follow.
    var left=WASH_LEFT-5, right=WASH_RIGHT+5;
    beam(left,4,left,ground,10);
    beam(right,4,right,ground,10);
    plate(right-6,2,12,4);
    var postA=WASH_RIGHT-WASH_RUN+20, postB=WASH_LEFT+WASH_RUN-20;
    beam(postA,WASH_TOP+(postA-WASH_LEFT)*WASH_SLOPE,postA,ground,8);
    beam(postB,WASH_TOP+(postB-WASH_LEFT)*WASH_SLOPE,postB,ground,8);
    for (var i=0;i<count;i++) {
      var t=washGeometry(i);
      var near=t.dir>0 ? left : right;
      beam(near,t.y+21,t.x+31*t.dir,t.y+31*WASH_SLOPE+5,5);
      plate(near-5,t.y,10,8);
    }

    // Full-width screened receiver and the electric return pump.
    plate(left-4,sump,right-left+8,15);
    rect(WASH_LEFT,sump,WASH_RIGHT-WASH_LEFT,5,edge);
    for (var bar=WASH_LEFT;bar<WASH_RIGHT;bar+=6) rect(bar,sump,2,4,light);
    rect(WASH_LEFT,sump+5,WASH_RIGHT-WASH_LEFT,3,alloy);
    for (i=0;i<2;i++) {
      plate((i?right:left)-10,ground-5,20,5);
      plate((i?postB:postA)-9,ground-5,18,5);
    }
    pipe([left,sump+10,14,sump+10,14,-49,28,-49,28,-40],7);
    for (var sy=36;sy<sump;sy+=WASH_PITCH) plate(9,sy,10,5);
    plate(3,ground-6,36,6);
    plate(5,sump,31,20);
    for (i=0;i<4;i++) rect(10+i*4,sump+4,2,12,edge);
    plate(28,sump+2,9,16);

    // A plain sheet-metal reservoir, sight glass, downturned outlet and
    // grated landing. The spout mouth is the water source at local y=16.
    var tap=WASH_LEFT+15;
    beam(1,5,164,5,9);
    beam(3,8,left,35,5);
    plate(0,-42,43,43);
    rect(2,-40,39,39,alloy);
    rect(1,-41,40,2,lip);
    rect(6,-37,25,32,edge);
    for (i=0;i<6;i++) rect(32,-35+i*5.6,i%5?4:7,1,steel);
    pipe([35,0,35,9,tap,9,tap,16],8);
    plate(tap-13,12,26,4);
    plate(44,0,120,9);
    for (i=46;i<162;i+=5) rect(i,2,3,5,edge);
    if (!open) rect(44,1,120,6,edge);
    for (i=46;i<161;i+=6) {
      if (open && i>60 && i<148) continue;
      c.fillStyle=open?'#e9b249':'#b05d42';
      c.beginPath(); c.moveTo(i,6); c.lineTo(i+3,1);
      c.lineTo(i+6,1); c.lineTo(i+3,6); c.fill();
    }

    // Folded aluminum channels in section. Their six-unit floors, spill
    // edges and three upright bars follow the native collision geometry.
    for (i=0;i<count;i++) {
      t=washGeometry(i);
      c.save(); c.translate(t.x,t.y); c.scale(t.dir,1);
      c.transform(1,WASH_SLOPE,0,1,0,0);
      rect(0,-10,WASH_RUN,10,'#465865');
      rect(0,-10,WASH_RUN,1.5,light);
      rect(0,0,WASH_RUN,6,edge);
      rect(0,0,WASH_RUN,4.5,alloy);
      rect(0,0,WASH_RUN,1.3,lip);
      rect(0,3.5,WASH_RUN,1,light);
      // Bearing blocks on the front rail carry the removable screen.
      for (var j=0;j<4;j++) {
        var hinge=6+j*92;
        plate(hinge-4,1,9,6);
        rect(hinge-1,2,3,3,edge);rect(hinge,2,1,1,lip);
      }
      c.restore();
    }
    return {sheet:sheet,count:count,open:open};
  }

  function drawWashRack(x,y) {
    var count=paydirt ? paydirt.trays : 3, open=millOpenForTrade();
    var b=washBed, ground=washScreenY(count)+26;
    if (!washArt || washArt.count!==count || washArt.open!==open) washArt=washRackArt(count,open);
    ctx.save(); ctx.translate(x,y);
    var plate=weatherShadeStructure(washArt,washArt.sheet,x-8,y-60,416,ground+64);
    ctx.drawImage(plate,-8,-60,416,ground+64);
    var fill=b ? b.head/WASH_RESERVE : paydirt ? paydirt.water/WASH_CAPACITY : 0;
    if (fill>0) {
      ctx.fillStyle='#318ea7'; ctx.fillRect(8,-7-28*fill,21,28*fill);
      ctx.fillStyle='#96daea'; ctx.fillRect(8,-7-28*fill,21,1);
    }
    if (!b || !b.clean) washDrawRibs(ctx,count);
    if (b) {
      washDrawNative(ctx,b);
      if (b.clean || b.pan) washDrawTurn(ctx,b);
    }
    ctx.restore();
  }
