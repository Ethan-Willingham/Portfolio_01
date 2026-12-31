  // A longitudinal cut through the working inserts, with the same
  // openings as bedDistance in the water and sediment shader.
  function washDrawRibs(c,count) {
    for (var i=0;i<count;i++) {
      var t=washGeometry(i);
      c.save();c.translate(t.x,t.y);c.scale(t.dir,1);c.transform(1,WASH_SLOPE,0,1,0,0);
      for (var j=0;j<3;j++) {
        var x=WASH_RIFFLE_START+WASH_RIFFLE_STEP*j;
        c.fillStyle='#1c3137';c.fillRect(x-24,0,48,1.5);
        for (var k=0;k<WASH_RIBS.length;k++) {
          var a=WASH_RIBS[k];
          c.fillStyle=k===3?'#adbbc0':'#182f35';
          c.fillRect(x+a[0],-a[2],a[1],a[2]);
          c.fillStyle=k===3?'#f0f5ec':'#92b5ae';
          c.fillRect(x+a[0],-a[2],a[1],.85);
        }
      }
      c.restore();
    }
  }
  // Orthographic projection of the insert as it rolls around its front
  // rail. All faces, cross ribs and grains share the same rotating frame.
  function washDrawInsert(c,t,pose) {
    var w=WASH_MAT_WIDTH,l=WASH_RUN,cs=pose.cos,si=pose.sin;
    var gear=washTurnEase(pose.angle/.45);
    function point(s,d,h) {
      var q=washMatPoint(t,pose,s,d,h);
      return [q.x+q.z*.16*gear,q.y+q.z*.09*gear];
    }
    function quad(a,b,d,e,color) {
      c.fillStyle=color;c.beginPath();c.moveTo(a[0],a[1]);c.lineTo(b[0],b[1]);
      c.lineTo(d[0],d[1]);c.lineTo(e[0],e[1]);c.closePath();c.fill();
    }
    function skin(s,x,d,y,h,color) {
      quad(point(s,d,h),point(x,d,h),point(x,y,h),point(s,y,h),color);
    }
    function stroke(a,b,px,col) {
      c.lineWidth=px;c.strokeStyle=col;c.beginPath();c.moveTo(a[0],a[1]);c.lineTo(b[0],b[1]);c.stroke();
    }
    function shank(s,wide,high,rubber) {
      var top=rubber?'#45666b':'#e1eaeb';
      var near=s+(t.dir>0?0:wide);
      quad(point(near,0,0),point(near,w,0),point(near,w,high),point(near,0,high),rubber?'#14282e':'#687d87');
      skin(s,s+wide,0,w,high,top);
      stroke(point(s+wide,0,high),point(s+wide,w,high),.7,rubber?'#102327':'#768c99');
      stroke(point(s,0,high),point(s,w,high),.65,rubber?'#749490':'#f5f9f5');
      quad(point(s,0,0),point(s+wide,0,0),point(s+wide,0,high),point(s,0,high),rubber?'#152627':'#8798a0');
    }
    c.save();c.lineJoin='round';
    // Rolled aluminum tray, galvanized side rails, rear return flange.
    var back=point(0,w,0),front=point(0,0,0);
    var panel=c.createLinearGradient(back[0],back[1],front[0],front[1]+.01);
    panel.addColorStop(0,'#8299a2');panel.addColorStop(.12,'#b3c3c8');
    panel.addColorStop(.78,'#96aab3');panel.addColorStop(1,'#637983');
    skin(0,l,0,w,0,panel);
    quad(point(0,w,0),point(l,w,0),point(l,w,6),point(0,w,6),'#445966');
    stroke(point(0,w,6),point(l,w,6),1.8,'#d8e3e5');
    stroke(point(0,w,0),point(l,w,0),1,'#243843');
    for (var slot=0;slot<3;slot++) {
      var mid=WASH_RIFFLE_START+WASH_RIFFLE_STEP*slot;
      skin(mid-25,mid+25,0,w,.1,'#172e35');
      skin(mid-24,mid+24,1,w-1,.1,'#27454b');
      // The transverse channels appear edge-on during the wash.
      for (var j=0;j<WASH_RIBS.length;j++) {
        var rib=WASH_RIBS[j];shank(mid+rib[0],rib[1],rib[2],j!==3);
      }
      for (var v=5;v<w;v+=9) {
        var bolt=point(mid+3,v,6);
        c.fillStyle='#465964';c.beginPath();c.arc(bolt[0],bolt[1],.93,0,6.284);c.fill();
      }
    }
    shank(0,2,5,false);shank(l-2,2,5,false);
    // The near lip is hinged independently. Rotate it away before
    // exposing the screen to the collector below.
    var release=washTurnEase((pose.angle-.59)/.22);
    var rise=4*(1-release),away=-5*release;
    quad(point(0,0,0),point(l,0,0),point(l,away,rise),point(0,away,rise),'#758c93');
    stroke(point(0,away,rise),point(l,away,rise),1.4,'#e2e9e8');
    for (var n=0;n<4;n++) {
      var pivot=point(6+n*92,0,0);
      c.fillStyle='#293f4c';c.beginPath();c.arc(pivot[0],pivot[1],2.3,0,6.284);c.fill();
      c.fillStyle='#c1cece';c.fillRect(pivot[0]-1,pivot[1]-1,2,2);
    }
    // Short steel crank makes the rotation readable at the ends.
    var crank=point(9,0,0),tip=[crank[0]+t.dir*10*cs,crank[1]-10*si];
    stroke(crank,tip,3,'#2f3840');stroke(crank,tip,1.6,'#e5ab43');
    c.restore();
  }
  function washDrawTurn(c,b) {
    var clean=b.clean,grains=clean?clean.grains:b.pan;
    var drawn=clean?washTurnEase(clean.time/.45):1;
    c.save();c.lineJoin='round';
    if (clean) {
      for (var i=0;i<b.trays.length;i++) washDrawInsert(c,b.trays[i],clean.poses[i]);
    }
    // One long removable concentrate pan projects in front of the
    // separate water screen. Its folded base is the collision surface.
    var left=WASH_LEFT,right=WASH_RIGHT,mid=(left+right)/2;
    var y=b.sump+1,offset=(1-drawn)*13;
    c.save();c.translate(0,offset);c.globalAlpha*=drawn;
    c.beginPath();c.moveTo(left-3,y-4);c.lineTo(right+3,y-4);c.lineTo(right,y+10);
    c.lineTo(mid,y+19);c.lineTo(left,y+10);c.closePath();
    c.lineWidth=2.5;c.strokeStyle='#15262c';c.stroke();
    c.fillStyle='#8ea3a4';c.fill();
    c.beginPath();c.moveTo(left,y-2);c.lineTo(right,y-2);c.lineTo(right-3,y+6);
    c.lineTo(mid,y+15);c.lineTo(left+3,y+6);c.closePath();
    c.fillStyle='#183c40';c.fill();
    c.fillStyle='#26585b';c.fillRect(left+1,y,right-left-2,3);
    c.fillStyle='#c9d9d9';c.fillRect(left-4,y-4,right-left+8,1.5);
    for (var side=0;side<2;side++) {
      var handle=side?right-2:left-7;
      c.fillStyle='#394854';c.fillRect(handle,y-2,9,8);
      c.fillStyle='#dfa446';c.fillRect(handle+1,y,7,3);
    }
    c.restore();
    for (i=0;i<grains.length;i++) {
      var q=grains[i],gold=q.g.item===0,ore=q.g.item>=0;
      var shear=q.stage===0?washTurnEase(clean.poses[q.tier].angle/.45):1;
      var x=q.x+q.z*.16*shear,py=q.y+q.z*.09*shear;
      // Ease into the pan's projection during the last part of the fall
      // so the transverse coordinate stays continuous through impact.
      if (q.stage>0) {
        var near=q.stage===2 ? 1 : washTurnEase((q.y-washPanFloor(b,q.x)+38)/30);
        x-=q.z*.16*near;py-=q.z*.145*near;
      }
      var r=gold?1.62:ore?1.38:.88;
      if (q.stage===1 && ore) {
        c.beginPath();c.moveTo(x,py);c.lineTo(x-q.vx*.015,py-q.vy*.015);
        c.strokeStyle=gold?'rgba(255,200,45,.70)':'rgba(45,54,60,.6)';c.lineWidth=1.4;c.stroke();
      }
      c.beginPath();c.arc(x,py,r,0,6.284);
      c.fillStyle=gold?'#ffca25':ore?'#35404e':'#d5b680';c.fill();
      if (ore) {
        c.lineWidth=.54;c.strokeStyle=gold?'#8c5410':'#bccbd2';c.stroke();
        c.fillStyle=gold?'#fff8aa':'#a7c6d0';c.fillRect(x-.77,py-.95,1.3,.85);
      }
    }
    c.restore();
  }
