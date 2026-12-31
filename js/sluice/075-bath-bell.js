  // A brass target on the overhead track. Impact drives both the bell and
  // a separate spring-loaded clapper. Fingers can wind it up for a free ring.
  var bathBell=null;
  function bathBellReset(){
    var b=bathToolBounds();
    bathBell={x:(b.curve.x0+b.curve.x1)/2,y:b.top-1,len:47,a:0,w:0,clapper:0,spin:0,flash:0,lock:0};
  }
  function bathBellAt(p){
    var b=bathBell;
    if(!b)return false;
    var d=Math.hypot(p.x-b.x-b.len*Math.sin(b.a),p.y-b.y-b.len*Math.cos(b.a));
    return d<Math.max(23,22/worldScale) && (d<20||!bathPlayDown(p,null,true,true));
  }
  function bathBellStrike(speed,g){
    var b=bathBell;
    if(!b||b.lock>0)return;
    var force=Math.min(1,Math.abs(speed)*.19);
    b.spin-=speed*2.5;b.flash=.68;b.lock=.48;
    if(!g){
      if(bathHand.target==='bell')bathHand.rang=true;
      // The user's drag already imparts angular momentum. Only a tap
      // needs an extra kick, otherwise a slow flick snaps to the stop.
      if(bathHand.target!=='bell'||!bathHand.moved||Math.abs(b.w)<1.4)b.w+=speed;
    }
    sfxPlay('bath-bell',{gain:.17+force*.42,rate:1.02-.04*force,jitter:.006,pan:.17*Math.sin(b.a)});
    if(!g)return;
    bathPlayLearn(g,'rings');
    if(g.person)g.person.surprise=.6;
    bathFloats.push({x:b.x,y:b.y+79,t:0,s:p3Name(g.s.id)+'  ×'+bathMemory(g).rings});
  }
  function bathBellTick(dt){
    var b=bathBell;if(!b)return;
    // Follow the rail when a landscape viewport changes height.
    var bounds=bathToolBounds();
    b.y=bounds.top-1;
    b.flash=Math.max(0,b.flash-dt);b.lock=Math.max(0,b.lock-dt);
    var n=Math.max(1,Math.ceil(120*dt)),h=dt/n;
    for(var i=0;i<n;i++){
      if(bathHand.target==='bell'&&bathHand.moved){
        var goal=bathLimit(Math.atan2(bathHand.tx-b.x,Math.max(1,bathHand.ty-b.y)),-1.14,1.14);
        b.w+=((goal-b.a)*160-14*b.w)*h;
        if(Math.abs(b.w)>3.5)bathBellStrike(b.w,null);
      }
      b.w-=h*(28*Math.sin(b.a)+1.8*b.w);
      b.a+=b.w*h;
      if(Math.abs(b.a)>1.25){b.a=Math.sign(b.a)*1.25;b.w*=-.54;}
      b.spin-=(b.clapper*114+b.spin*3+b.w*4)*h;b.clapper+=b.spin*h;
      if(Math.abs(b.clapper)>.58){b.clapper=Math.sign(b.clapper)*.58;b.spin*=-.62;}
    }
  }
  function bathBellContact(g,held){
    var b=bathBell,s=g.s;
    if(!b||g.loft||g.paid||s.y>b.y+110||Math.abs(s.x-b.x)>108)return;
    var ca=Math.cos(b.a),sa=Math.sin(b.a),dx=s.x-b.x-b.len*sa,dy=s.y-b.y-b.len*ca;
    var d=Math.hypot(dx,dy),depth=s.r+14-d;
    if(depth<=0)return;
    var nx=d>0?dx/d:0,ny=d>0?dy/d:1,tangent=nx*ca-ny*sa;
    var closing=b.len*b.w*tangent-s.vx*nx-s.vy*ny;
    var inv=held?0:1/Math.max(.45,bathPlayMass(s)),bellInv=1/.56;
    var denom=inv+tangent*tangent*bellInv;
    if(denom<.06)return;
    s.x+=nx*depth*inv/denom;s.y+=ny*depth*inv/denom;
    b.a-=bathLimit(depth*tangent*bellInv/(b.len*denom),-.15,.15);
    if(closing<=0)return;
    var impulse=1.54*closing/denom;
    b.w=bathLimit(b.w-impulse*tangent*bellInv/b.len,-10,10);
    s.vx+=nx*impulse*inv;s.vy+=ny*impulse*inv;
    if(!held)bathGuestHit(s,nx,ny,closing);
    if(closing>58)bathBellStrike((nx<0?1:-1)*Math.min(6,closing/40),held?null:g);
  }
  function bathBellDraw(c){
    var b=bathBell;if(!b)return;
    c.save();c.translate(b.x,b.y);c.lineJoin='round';c.lineCap='round';
    c.fillStyle='#172129';c.fillRect(-11,-8,22,16);
    c.fillStyle='#c48541';c.fillRect(-9,-6,18,11);
    c.fillStyle='#ffe19a';c.fillRect(-8,-6,16,2);
    c.rotate(-b.a);
    c.fillStyle='#311d1a';c.fillRect(-4,1,8,b.len-8);c.fillStyle='#b67836';c.fillRect(-2,2,4,b.len-9);
    c.fillStyle='#ffe1a0';c.fillRect(-2,2,1.5,b.len-9);
    bathPlayPin(c,0,0,5);
    c.fillStyle='#513527';c.fillRect(-7,b.len-22,14,9);
    c.fillStyle='#ffca70';c.fillRect(-6,b.len-20,12,4);
    c.translate(0,b.len);
    var light=c.createRadialGradient(0,2,9,0,2,42);
    light.addColorStop(0,'rgba(255,180,61,'+(.33+b.flash*.84)+')');
    light.addColorStop(1,'rgba(244,142,65,0)');
    c.fillStyle=light;c.fillRect(-43,-43,86,88);
    if(b.flash>0){
      var progress=1-b.flash/.68;
      c.save();c.globalAlpha=1-progress;c.lineWidth=2.2;c.strokeStyle='#ffeb9e';
      for(var j=0;j<10;j++){
        c.rotate(Math.PI/5);c.beginPath();c.moveTo(20+36*progress,0);c.lineTo(32+28*progress,0);c.stroke();
      }
      c.restore();
    }
    c.save();c.rotate(b.clapper);c.fillStyle='#402316';c.fillRect(-2,0,4,17);
    bathPlayPin(c,0,18,5.2);c.restore();
    var brass=c.createLinearGradient(-18,0,18,0);
    brass.addColorStop(0,'#a95722');brass.addColorStop(.26,'#ffd15c');brass.addColorStop(.35,'#fff3a0');
    brass.addColorStop(.57,'#efac3a');brass.addColorStop(.84,'#89401c');brass.addColorStop(1,'#ffcb67');
    c.fillStyle=brass;c.lineWidth=3;c.strokeStyle='#31190f';c.beginPath();c.moveTo(-20,10);
    c.bezierCurveTo(-10,1,-19,-16,0,-17);c.bezierCurveTo(19,-16,10,1,20,10);
    c.lineTo(20,13);c.lineTo(-20,13);c.closePath();c.fill();c.stroke();
    c.fillStyle='#fff4a9';c.fillRect(-18,9,31,1.5);
    c.fillStyle='#6c391a';c.fillRect(-15,5,30,2);
    c.fillStyle='#17434c';c.beginPath();c.moveTo(0,-11);c.lineTo(5,-4);
    c.lineTo(0,2);c.lineTo(-5,-4);c.closePath();c.fill();
    c.fillStyle='#fff8bd';c.fillRect(-1,-6,2,4);
    c.restore();
  }
