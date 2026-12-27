  // A brass target on the overhead track. Impact drives both the bell and
  // a separate spring-loaded clapper. Fingers can wind it up for a free ring.
  var bathBell=null;
  function bathBellReset(){
    var b=bathToolBounds();
    bathBell={x:(b.curve.x0+b.curve.x1)/2,y:b.top-1,len:47,a:0,w:0,clapper:0,spin:0,flash:0,lock:0};
  }
  function bathBellAt(p){
    var b=bathBell;
    return b&&Math.hypot(p.x-b.x-b.len*Math.sin(b.a),p.y-b.y-b.len*Math.cos(b.a))<Math.max(21,22/worldScale);
  }
  function bathBellStrike(speed,g){
    var b=bathBell;
    if(!b||b.lock>0)return;
    var force=Math.min(1,Math.abs(speed)*.19);
    b.spin-=speed*2.5;b.flash=.68;b.lock=.48;
    if(!g)b.w+=speed;
    sfxPlay('bath-bell',{gain:.16+force*.42,rate:1.09-.16*force});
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
    c.fillStyle='#34180f';c.fillRect(-9,-8,18,14);c.fillStyle='#be8742';c.fillRect(-7,-7,14,12);
    hearthIronBolt(c,0,0,4);
    c.rotate(-b.a);
    c.fillStyle='#331910';c.fillRect(-3,1,6,b.len-8);c.fillStyle='#ecb66e';c.fillRect(-1,2,2,b.len-9);
    c.translate(0,b.len);
    if(b.flash>0){
      var progress=1-b.flash/.68;
      c.save();c.globalAlpha=1-progress;c.lineWidth=2.2;c.strokeStyle='#ffeb9e';
      for(var j=0;j<10;j++){
        c.rotate(Math.PI/5);c.beginPath();c.moveTo(20+36*progress,0);c.lineTo(32+28*progress,0);c.stroke();
      }
      c.restore();
    }
    c.save();c.rotate(b.clapper);c.fillStyle='#402316';c.fillRect(-2,0,4,14);
    c.beginPath();c.arc(0,15,5,0,Math.PI*2);c.fillStyle='#e2a846';c.fill();c.strokeStyle='#34180f';c.lineWidth=2;c.stroke();c.restore();
    var brass=c.createLinearGradient(-15,0,15,0);
    brass.addColorStop(0,'#a95722');brass.addColorStop(.26,'#ffd15c');brass.addColorStop(.35,'#fff3a0');
    brass.addColorStop(.57,'#efac3a');brass.addColorStop(.84,'#89401c');brass.addColorStop(1,'#ffcb67');
    c.fillStyle=brass;c.lineWidth=3;c.strokeStyle='#31190f';c.beginPath();c.moveTo(-17,10);
    c.bezierCurveTo(-6,1,-16,-13,0,-14);c.bezierCurveTo(16,-13,6,1,17,10);c.closePath();c.fill();c.stroke();
    c.fillRect(-16,7,32,3);c.fillStyle='#fff4a9';c.fillRect(-14,7,23,1.5);
    c.fillStyle='#6c391a';c.fillRect(-11,3,22,2);
    c.restore();
  }
