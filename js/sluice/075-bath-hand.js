  /* ---- Direct gestures. Coordinates are in the same bath frame as fluid. ---- */
  function bathBusy() {return bathHand.id!==null || hearthTendBusy();}
  function bathHandCancel() {
    var h=bathHand;h.id=null;h.target='';h.show=false;h.vx=h.vy=0;
    bathPlayCancel();hearthTendCancel();
  }
  function bathHandDown(e,p,action) {
    var h=bathHand, id=e.pointerId, w=bathClientToWorld(e);
    if(!w || !bathMainRoomVisible())return false;
    if(action==='pump' || hearthTendAt(p) || bathSpecial==='poker'){
      if(hearthTendDown(p,id,action==='pump'?'bellows':bathSpecial==='poker'?'poker':'')){
        hearthCapture(e);bathPtrDown=false;h.id=id;h.target='fire';return true;
      }
    }
    if(action||bathTool.mode)return false;
    var target='', guest=bathGuestAt(w.x,w.y);
    if((bathSpecial==='brush'||bathSpecial==='paddle') && w.y<bathInteriorBottom()+20)target=bathSpecial;
    else if(!guest){
      target=bathBellAt(w)?'bell':bathLoftHit(w);
      if(!target && bathPlayDown(w,id))target='toy';
      if(!target && bathVentAt(w)){
        target='vent';
        var box=bathVentWall();
        h.start=bathVentOffset(w.x,box);
        bathVentSlide(w.x,box,h.start);
      }
    }
    if(!target)return false;
    h.target=target;h.id=id;
    if(target==='bell')h.rang=false;
    h.x=h.tx=h.x0=w.x;h.y=h.ty=h.y0=w.y;
    h.vx=h.vy=0;h.moved=false;h.show=true;
    if(target==='cold'||target==='falls')h.start=bathFixture(target).x;
    hearthCapture(e);bathNoticeT=0;bathPtrDown=false;
    return true;
  }
  function bathHandMove(e,up) {
    if(!bathMode || gamePaused || bathFading)return false;
    var h=bathHand, id=e.pointerId, w=bathClientToWorld(e);
    if(!w)return false;
    if(h.id!==null&&id!==h.id)return true;
    if(!up && typeof bathGazeAt==='function')bathGazeAt(w.x,w.y);
    if(h.id===null){
      if(!up && (bathSpecial==='paddle'||bathSpecial==='brush')){
        h.show=e.pointerType==='mouse'&&bathToolPointerInRoom(e)&&w.y<bathInteriorBottom()+20;
        h.x=w.x;h.y=w.y;h.vx=h.vy=0;
      }
      return false;
    }
    if(Math.hypot(w.x-h.x0,w.y-h.y0)>8)h.moved=true;
    h.tx=w.x;h.ty=w.y;
    var k=h.target;
    if(k==='fire'){
      if(up)hearthTendUp(hearthCSSPoint(e),id);else hearthTendMove(hearthCSSPoint(e),id);
    }else if(k==='vent'){
      bathVentSlide(w.x,bathVentWall(),h.start);
    }else if(k==='bell'){
      if(up && (!h.moved || !h.rang)) {
        bathBellStrike(h.moved ? (w.x<h.x0 ? -3.6 : 3.6) : 2.4,0);
        if(!h.moved && p3InviteCandidate()) p3Invite(true);
      }
    }else if(k==='toy'){
      if(up)bathPlayUp(w,id);else bathPlayMove(w,id);
    }else if(k==='falls'||k==='cold'){
      if(h.moved)bathLoftMove(k,h.start+w.x-h.x0);
      else if(up)bathLoftGate(k);
    }else if(k==='current'&&up){
      bathHouse.reverse=!bathHouse.reverse;sfxPlay('ui-click');
    }
    if(up) {
      h.id=null;h.target='';h.show=false;
      if(k!=='fire' && k!=='vent')saveNow('bath-play');
    }
    return true;
  }
  function bathLodgeTick(dt) {
    if(!bathHouse)bathHouseInit(null);
    if(!bathMode||gamePaused||bathFading)return;
    // A warm vacant lodge greets one visitor. Waiting guests retain their
    // outdoor identity. The second spot stays open for an invitation.
    if (typeof p3InviteCandidate === 'function' && typeof siphon !== 'undefined' &&
        !bathGuests.length && bathCanServe() && p3InviteCandidate()) {
      bathHand.welcome = (bathHand.welcome || 0) + dt;
      if (bathHand.welcome > 2.8) { p3Invite(true); bathHand.welcome = 0; }
    } else bathHand.welcome = 0;
    bathLoftTick(dt);
    if(typeof bathBellTick==='function')bathBellTick(dt);
    if(typeof bathWeatherTick==='function')bathWeatherTick(dt);
    var h=bathHand,tool=h.target;
    if(h.id===null || (tool!=='brush'&&tool!=='paddle'))return;
    var n=Math.ceil(dt*100),ds=dt/n,ox=h.x,oy=h.y;
    for(var j=0;j<n;j++){
      h.vx+=((h.tx-h.x)*1800-h.vx*69)*ds;
      h.vy+=((h.ty-h.y)*1800-h.vy*69)*ds;
      var max=Math.min(1,1280/Math.max(1,Math.hypot(h.vx,h.vy)));
      h.x+=h.vx*max*ds;h.y+=h.vy*max*ds;
      var q=bathToolProject(h.x,h.y,h.vx,h.vy,tool==='brush'?4:15);
      h.x=q[0];h.y=q[1];h.vx=q[2];h.vy=q[3];
    }
    var vx=(h.x-ox)/dt,vy=(h.y-oy)/dt;
    if(tool==='brush') {bathBrushStroke(h.x,h.y,vx,vy,dt);return;}
    var length=Math.hypot(vx,vy);
    bathPlayPaddle(h.x,h.y,vx,vy,dt);
    bathGuestColliders.push(bathToolCircleBoundary(h.x,h.y,21,vx,vy));
    if(length>12&&bathWater>0){
      var factor=Math.min(24*dt,135/length);
      var hits=liquidToolImpulse(h.x,h.y,78,vx*factor,vy*factor);
      if(hits>0){
        bathVaporImpulse(h.x,h.y,Math.min(1,length/640));
        if(length>170&&(!h.lap||hearthToolTime-h.lap>0.34)){
          sfxPlay('liquid-exit',{gain:Math.min(.22,length*.00031),rate:1.16});h.lap=hearthToolTime;
        }
      }
    }
    bathGuests.forEach(function(g){
      if(g.paid||g.loft)return;
      var s=g.s,dx=s.x-h.x,dy=s.y-h.y,d=Math.max(1,Math.hypot(dx,dy));
      var penetration=s.r+21-d;if(penetration<=0)return;
      g.manual=true;g.hop=null;
      var dv=Math.max(0,((vx-s.vx)*dx+(vy-s.vy)*dy)/d);
      var push=Math.min(480,0.7*dv+penetration*4);
      s.vx+=push*dx/d;s.vy+=push*dy/d;s.spin+=dt*(vx*dy-vy*dx)/d*0.45;
      bathGuestHit(s,dx/d,dy/d,push);
    });
  }
  function bathDrawHand(c) {
    var h=bathHand;
    if(!h.show||!bathSpecial)return;
    if(bathSpecial==='brush'){bathBrushDraw(c,h.x,h.y,h.vx,h.vy,h.id!==null);return;}
    if(bathSpecial!=='paddle')return;
    c.save();c.translate(h.x,h.y);c.rotate(.42+bathLimit(h.vx/1600,-.52,.52));
    c.lineWidth=3;c.strokeStyle='#321e18';c.fillStyle='#c37a42';c.lineJoin='round';
    c.beginPath();c.moveTo(-15,21);c.lineTo(-15,-17);c.lineTo(-4,-31);c.lineTo(-4,-91);
    c.lineTo(-12,-94);c.lineTo(-12,-100);c.lineTo(12,-100);c.lineTo(12,-94);
    c.lineTo(4,-91);c.lineTo(4,-31);c.lineTo(15,-17);c.lineTo(15,21);c.closePath();c.fill();c.stroke();
    c.fillStyle='#ffc788';c.fillRect(-3,-87,2,52);c.fillRect(-12,-14,3,32);
    c.fillRect(-2,-22,2,40);c.fillStyle='#7f402b';c.fillRect(6,-12,3,30);
    c.fillStyle='#664134';c.fillRect(-14,8,28,7);c.fillStyle='#edba70';c.fillRect(-14,9,28,3);
    c.restore();
  }
  // Use the same picking shapes as a press. A mouse can explore the room
  // before picking something up. Touch keeps the next recommended action.
  function bathPointHint(){
    var p=hearthHand;
    if(!p.visible||bathToolTouchControls()||bathDesk||bathSpecial||bathBusy()||bathTool.mode||
       p.mode!=='hand'||p.rack||p.silos||hearthPress||hearthDrag||!bathHouse)return '';
    var w={x:cam.x+p.x/worldScale,y:cam.y+p.y/worldScale};
    var L=hearthRoomLayout();
    if(!p.tools && hearthContains(L.scuttle,p.x,p.y))return 'Tap the bucket or drag a piece into the firebox.';
    if(!p.tools && hearthContains(L.striker,p.x,p.y))return 'Tap the striker or swipe it over the fuel to make sparks.';
    if(hearthButtons.some(function(b){return hearthContains(b,p.x,p.y);}))return '';
    var lever=hearthTendAt(p);
    if(lever==='bellows')return 'Tap quickly or pump up and down for more heat. The fire burns through fuel faster.';
    if(lever==='door')return 'Turn the round vent under the coals to change how fast they burn.';
    var g=bathGuestAt(w.x,w.y);
    if(g)return p3Name(g.s.id)+' · '+bathTrait(g)+' · '+bathMood(g)+'. Drag and release to toss.';
    if(bathVentAt(w))return 'Slide the brass handle right to cool the bath. Slide left to keep the heat in.';
    if(bathBellAt(w))return p3InviteCandidate() ? 'Ring to welcome '+p3Name(p3InviteCandidate().id)+'.' : 'Toss a guest at the bell to record a trick.';
    var k=bathLoftHit(w)||bathPlayDown(w,null,true);
    if(k==='cold'||k==='falls')return 'Drag the rim to slide the pool. Tap to '+(!bathLofts[k].count?'fill it.':bathLofts[k].open?'close the gate.':'drain it into the bath.');
    if(k)return bathGears[k][0]+' · '+bathGears[k][1];
    return '';
  }
