  // Lunar light falls from the upper left. The little pilots carry their
  // own lights. They go home to a glass observation tank outside the shop.
  function lunarGlow(x,y,r,color,alpha) {
    var g=ctx.createRadialGradient(x,y,0,x,y,r);
    g.addColorStop(0,color); g.addColorStop(1,color+'00');
    ctx.save(); ctx.globalAlpha*=alpha; ctx.globalCompositeOperation='lighter';
    ctx.fillStyle=g; ctx.fillRect(x-r,y-r,r*2,r*2); ctx.restore();
  }
  function lunarPilot(x,y,k,t,size,look) {
    var col=LUNAR_COLORS[k],blink=(t+k*2.15)%4.9<.15;
    lunarGlow(x,y,19*size,col,.25);
    ctx.save(); ctx.translate(x,y);
    ctx.scale(size*(1+.06*Math.sin(t*4+k)),size*(1-.06*Math.sin(t*4+k)));
    ctx.fillStyle='#0c1222'; ctx.beginPath(); ctx.ellipse(0,0,6.7,6,0,0,Math.PI*2); ctx.fill();
    ctx.fillStyle=lunarTones[k][3]; ctx.beginPath(); ctx.ellipse(0,0,6,5.3,0,0,Math.PI*2); ctx.fill();
    ctx.fillStyle=col; ctx.beginPath(); ctx.ellipse(-.6,-.85,5.3,4.25,0,0,Math.PI*2); ctx.fill();
    ctx.fillStyle='#fffdea'; ctx.fillRect(-4,-3,2,1);
    ctx.fillStyle='#1d1b2b'; ctx.beginPath(); ctx.ellipse(look,0,3.2,blink? 0.55:3.3,0,0,Math.PI*2); ctx.fill();
    if (!blink) {
      ctx.fillStyle='#fffdef'; ctx.beginPath(); ctx.arc(look,0,2.7,0,Math.PI*2); ctx.fill();
      ctx.fillStyle='#162036'; ctx.beginPath(); ctx.arc(1.7*look,.1,1.7,0,Math.PI*2); ctx.fill();
      ctx.fillStyle='#fff'; ctx.fillRect(look,-1.3,1,1);
    }
    ctx.restore();
  }
  function drawLunarHomeCrew() {
    var x=(DECK_CENTER_COL+5.36)*TILE, y=DECK_ROW*TILE-17;
    if (x<cam.x-37 || x>cam.x+screenW+37 || y<cam.y || y>cam.y+screenH+55) return;
    var t=performance.now()/1000;
    ctx.save(); ctx.translate(x,y);
    ctx.fillStyle='#1a1e28'; ctx.fillRect(-22,-7,44,7);
    ctx.fillStyle='#694029'; ctx.fillRect(-20,-10,40,7);
    ctx.fillStyle='#e2ac62'; ctx.fillRect(-20,-10,40,1.5);
    for (var n=0;n<3;n++) {
      ctx.fillStyle=lunar.samples[n+3]>=5?LUNAR_COLORS[n+3]:'#2a2730';
      ctx.fillRect(n*6-8,-6,4,2.5);
    }
    ctx.fillStyle='#112635db'; ctx.strokeStyle='#c2dbd5'; ctx.lineWidth=1;
    ctx.beginPath(); ctx.moveTo(-18,-10); ctx.lineTo(-18,-20);
    ctx.arc(0,-20,18,Math.PI,Math.PI*2); ctx.lineTo(18,-10); ctx.fill(); ctx.stroke();
    for (var i=0;i<lunar.crew.length;i++) {
      var px=(i-(lunar.crew.length-1)/2)*10;
      lunarPilot(px,-15-Math.abs(Math.cos(t+i*2))*(9-Math.abs(px)*.4),lunar.crew[i].kind,t,.73,player.x>x?1:-1);
    }
    ctx.strokeStyle='#e0fdffad'; ctx.lineWidth=2; ctx.beginPath(); ctx.arc(0,-20,15,3.48,4.3); ctx.stroke();
    ctx.restore();
  }
  function drawLunarCapsule(x,y,pod) {
    var col=LUNAR_COLORS[pod.kind];
    lunarGlow(x,y,46,col,.52+.14*Math.sin(lunar.t*4));
    ctx.save(); ctx.translate(x,y);
    ctx.fillStyle='#090f1c'; ctx.fillRect(-11,-12,22,24);
    ctx.fillStyle='#996035'; ctx.fillRect(-12,-11,24,21);
    ctx.fillStyle='#ffcf88'; ctx.fillRect(-12,-11,24,2);
    ctx.fillStyle='#1c202d'; ctx.fillRect(-9,-9,18,18);
    lunarPilot(0,0,pod.kind,lunar.t,.98,Math.sin(lunar.t));
    ctx.fillStyle='#63341d'; ctx.fillRect(-12,10,24,3);
    ctx.fillStyle=col; ctx.fillRect(-4,-14,8,2);
    ctx.strokeStyle='#e5ffffad'; ctx.lineWidth=.7;
    ctx.beginPath(); ctx.arc(0,0,8,0,Math.PI*2); ctx.stroke(); ctx.restore();
  }
  function lunarRockPass(c0,c1,r0,r1) {
    var m=lunar;
    for (var c=c0;c<=c1;c++) {
      var cc=lunarCol(c),h=m.top[cc],x=c*TILE;
      for (var r=Math.max(h,r0);r<=r1;r++) {
        var k=lunarAt(c,r), y=r*TILE;
        if (!k) { drawLunarWall(cc,r,x,y,r-h); continue; }
        var edges=(lunarAt(c,r-1)?0:1)|(lunarAt(c+1,r)?0:2)|(lunarAt(c,r+1)?0:4)|(lunarAt(c-1,r)?0:8);
        drawLunarRock(cc,r,x,y,r-h,k,edges,m.t);
      }
    }
  }
  var lunarSection;
  function lunarTerrain(left,right,top,bottom) {
    var m=lunar,p=m.rig;
    var c0=Math.floor(left/TILE)-1,c1=Math.ceil(right/TILE)+1;
    var r0=Math.max(0,Math.floor(top/TILE)),r1=Math.ceil(bottom/TILE);
    // Paint the cut at integer resolution before scaling. A single scaled
    // blit prevents hairline seams between neighbouring tiles at odd zooms.
    var dst=ctx, x0=c0*TILE, y0=r0*TILE;
    var width=(c1-c0+1)*TILE,height=(r1-r0+1)*TILE;
    if (height>0) {
      if (!lunarSection || lunarSection.width<width || lunarSection.height<height)
        lunarSection=lunarPlate(width+64,height+64);
      ctx=lunarSection.getContext('2d');
      ctx.setTransform(1,0,0,1,-x0,-y0);
      ctx.clearRect(x0,y0,width,height);
      ctx.imageSmoothingEnabled=false;
      try {
        lunarRockPass(c0,c1,r0,r1);
      } finally { ctx=dst; }
      ctx.imageSmoothingEnabled=false;
      ctx.drawImage(lunarSection,0,0,width,height,x0,y0,width,height);
    }
    for (var c=c0;c<=c1;c++) {
      var cc=lunarCol(c),h=m.top[cc],x=c*TILE;
      if (top>h*TILE+2 || bottom<h*TILE-110) continue;
      if (cc===92) drawLunarLander(x+16,h*TILE,m.t,m.crew.length);
      // Jagged low outcrops silhouetted above the dust, never over a cut.
      if (!lunarAt(c,h) || Math.abs(cc-LUNAR_PAD)<6) continue;
      for (var b=0;b<4;b++) {
        var seed=tileHash01(cc,b,73);
        var w=1+seed*seed*seed*12;
        var lx=x+3+b*7,ly=h*TILE;
        ctx.fillStyle='#262e41'; ctx.fillRect(lx,ly,w*1.4,1);
        ctx.fillStyle='#5a6176'; ctx.fillRect(lx-w*.5,ly-w*.36,w,w*.36);
        ctx.fillStyle='#939bad'; ctx.fillRect(lx-w*.36,ly-w*.6,w*.62,w*.5);
        ctx.fillStyle='#e5e0de'; ctx.fillRect(lx-w*.36,ly-w*.6,w*.42,1);
      }
    }
    // Raking light fades in the rock. Keep a broad lit field around the
    // rig so players can read branches of a tunnel before choosing a cut.
    var depth=p.y+PLAYER_H-LUNAR_SURFACE*TILE;
    if (depth>0) {
      var dark=ctx.createRadialGradient(p.x+11,p.y+12,38,p.x+11,p.y+12,247);
      dark.addColorStop(0,'#05061900'); dark.addColorStop(.54,'#05061938'); dark.addColorStop(1,'#040718cd');
      ctx.save(); ctx.globalAlpha=lunarEase(depth/280); ctx.fillStyle=dark;
      ctx.fillRect(left-1,top-1,right-left+2,bottom-top+2); ctx.restore();
      lunarGlow(p.x+11+p.dir*17,p.y+13,82,'#ffd29f',.19);
    }
    for (var i=0;i<LUNAR_PODS.length;i++) {
      var pod=LUNAR_PODS[i], found=!lunarAt(pod.c,pod.r);
      var px=m.camX+lunarDelta(pod.c+.5,m.camX/TILE)*TILE;
      if (px<left-60 || px>right+60) continue;
      var sy=m.top[pod.c]*TILE,py=(pod.r+.5)*TILE,col=LUNAR_COLORS[pod.kind];
      var mastCol=pod.c-1, mastY=m.top[mastCol]*TILE;
      if (mastY>=top-3 && mastY<=bottom+50 && lunarAt(mastCol,m.top[mastCol]))
        drawLunarMast(px-32,mastY,m.t,col,found);
      if (py>top-60 && py<bottom+130) lunarGeode(px,py,pod,found);
      if (!found && py<bottom+50 && py>top-50) drawLunarCapsule(px,py,pod);
    }
    // The rock, open tubes and capsule artwork share the same discovery
    // edge. The pulsing radio guide remains readable through uncut rock.
    if (prepareDarknessOverlay(r0,r1,c0,c1,m)) drawDarknessOverlay();
    for (i=0;i<LUNAR_PODS.length;i++) {
      pod=LUNAR_PODS[i];
      if (lunarAt(pod.c,pod.r)) {
        px=m.camX+lunarDelta(pod.c+.5,m.camX/TILE)*TILE;
        if (px<left-2 || px>right+2) continue;
        sy=m.top[pod.c]*TILE; py=(pod.r+.5)*TILE; col=LUNAR_COLORS[pod.kind];
        ctx.save(); ctx.fillStyle=col;
        for (var ray=sy+((m.t*39)%24);ray<py-16;ray+=24) {
          if (ray<top || ray>bottom) continue;
          ctx.globalAlpha=.62;
          ctx.fillRect(px-1,ray,2,3); ctx.globalAlpha=.26; ctx.fillRect(px-1,ray-6,2,5);
        }
        ctx.restore();
      }
    }
  }
  // Map the lunar cut to the cab's piston strokes. Never look up a tile at
  // these coordinates in the valley, or spawn grit in the parked mine.
  function lunarBoreTile(k,bore) {
    var tones=lunarTones[k];
    return {type:k===1?'dirt':'stone',ownDebris:true,bore:bore,palette:{mid:tones[3],hi:tones[6],bot:tones[0]}};
  }
  function lunarCutTile(d) {
    if (!d.tile) d.tile=lunarBoreTile(d.k,lunar.bores[d.idx]);
    var hp=ORES[d.tile.type].hp;
    var progress=d.progress*hp;
    d.tile.hp=hp-Math.floor(progress);
    d.hitTime=d.seconds/hp;
    d.timer=d.hitTime*(1-(progress%1));
    return d.tile;
  }
  function lunarDrawBores(left,right,top,bottom) {
    var m=lunar,c0=Math.floor(left/TILE),c1=Math.floor(right/TILE);
    for (var key in m.bores) {
      var idx=+key,r=Math.floor(idx/LUNAR_COLS),cc=idx%LUNAR_COLS;
      if ((r+1)*TILE<=top || r*TILE>=bottom) continue;
      // Keep the hash and face geometry in canonical coordinates, even
      // when the rig approaches from the other side of the meridian.
      for (var c=c0+lunarCol(cc-c0);c<=c1;c+=LUNAR_COLS) {
        ctx.save();
        ctx.translate((c-cc)*TILE,0);
        drawDrillBore(r,cc,lunarBoreTile(m.rock[idx],m.bores[key]));
        ctx.restore();
      }
    }
  }
  function lunarDrawRig(dt,left,right,top,bottom) {
    var m=lunar,p=m.rig;
    drawRigShadow(p.x + PLAYER_W / 2 + 4, p.y + PLAYER_H, true, 1);
    for (var i=0;i<m.dust.length;i++) {
      var b=m.dust[i]; ctx.fillStyle=b.color; ctx.globalAlpha=Math.min(1,b.life*3);
      ctx.fillRect(b.x,b.y,b.size,b.size);
    }
    ctx.globalAlpha=1;
    if (p.wash && !PERF_DISABLE_ROCKET && rocketTune.enabled && rocketTune.wash_enabled) drawRocketWash(p.wash);
    if (p.thrustSpool>.035) {
      var coast=m.intro>0?lunarEase((m.intro-2.3)/.7):0;
      var room=m.intro>0?Math.max(1,m.entry.floor-p.y+1):29;
      var clock=m.intro>0?m.entry.skyTime+m.entry.elapsed:m.skyTime+m.t;
      drawRigBurn(p,clock,p.thrustSpool,false,coast,room);
    }
    // Reuse the complete cab, tracks, suspension and articulated drill.
    // The save system and all other consumers always see the valley rig.
    var oldPlayer=player, oldDrill=drilling, oldRocket=rocketIntensity;
    try {
      p.fuel=oldPlayer.fuel;
      player=p; drilling=m.dig; rocketIntensity=p.thrustSpool;
      var d=m.dig,tile=d && lunarCutTile(d),before=tile && tile.bore && tile.bore.progress;
      playerFxTick();
      updateDrillAnim(dt,tile);
      var cut=drillAnim.stroke;
      if (d && cut && cut.drill===d && cut.bite>.8 && !d.reseating && !combatReduceMotion && Math.random()<dt*24) {
        lunarChips(cut.x+cut.dx*(cut.feed+cut.radius)-cut.dy*cut.v,cut.y+cut.dy*(cut.feed+cut.radius)+cut.dx*cut.v,LUNAR_COLORS[d.k],1,43);
      }
      if (tile && tile.bore) {
        if (tile.bore.progress!==before || m.bores[d.idx]!==tile.bore) m.dirty=true;
        m.bores[d.idx]=tile.bore;
      }
      lunarDrawBores(left,right,top,bottom);
      drawPlayer();
      if (m.intro) lunarCabGlint(m.entry);
      if (drillAnim.stroke) drawToothContact(drillAnim.stroke);
    } finally {
      player=oldPlayer; drilling=oldDrill; rocketIntensity=oldRocket;
    }
    lunarRescueFlare();
    for (i=0;i<m.friends.length;i++) {
      var friend=m.friends[i];
      lunarPilot(friend.x,friend.y,m.crew[i].kind,m.t,.85,p.dir);
    }
  }

  // Once the last pod goes quiet, the receiver can pick up the minerals
  // still missing from the lander. Search once per cell or fresh cut.
  function lunarLensTarget(m,x,y) {
    var col=lunarCol(Math.floor(x)),row=Math.floor(y),last=m.lensTarget;
    if (last && last.col===col && last.row===row && last.cuts===m.total) return last.ore;
    var best,dist=Infinity;
    for (var i=0;i<m.rock.length;i++) {
      var k=m.rock[i];
      if (k<3 || k>5 || m.samples[k]>=5) continue;
      var c=i%LUNAR_COLS,r=Math.floor(i/LUNAR_COLS);
      var dx=lunarDelta(c,col),dy=r-row,d=dx*dx+dy*dy;
      if (d<dist) { dist=d; best={c:c,r:r,kind:k}; }
    }
    m.lensTarget={col:col,row:row,cuts:m.total,ore:best};
    return best;
  }
  function lunarBearing() {
    var m=lunar,p=m.rig,dist=Infinity,best;
    var x=(p.x+11)/TILE,y=(p.y+13)/TILE;
    if (m.crew.length===LUNAR_PODS.length) {
      if (lunarPrism()) return;
      var ore=lunarLensTarget(m,x,y);
      if (ore) return {x:lunarDelta(ore.c+.5,x),y:ore.r+.5-y,kind:ore.kind,ore:true};
      return;
    }
    for (var i=0;i<LUNAR_PODS.length;i++) {
      var pod=LUNAR_PODS[i];
      if (!lunarAt(pod.c,pod.r)) continue;
      var dx=lunarDelta(pod.c+.5,x), dy=pod.r+.5-y;
      if (Math.hypot(dx,dy)<dist) {
        dist=Math.hypot(dx,dy);
        best={x:dx,y:dy,d:dist,kind:pod.kind};
      }
    }
    return best;
  }
  function lunarReturnRect() {
    var w=viewW<550?86:viewW<920?116:146;
    return {x:viewW-w-12,y:viewH-56,w:w,h:46};
  }
  function lunarReturnHit(x,y) {
    var b=lunarReturnRect();
    return !lunar.intro && !lunar.depart && !lunar.hidden && x>=b.x && x<b.x+b.w && y>=b.y && y<b.y+b.h;
  }
  function lunarText(s,x,y,size,color,align) {
    ctx.fillStyle=color; ctx.font='bold '+size+'px '+UI_FONT;
    ctx.textBaseline='middle'; ctx.textAlign=align||'left'; ctx.fillText(s,x,y);
  }
  // Three transmitter lights echo the rescue signals below. Leave an
  // untouched flight clear and fade the bearing as the ground appears.
  function lunarCourseCue(e,w,h) {
    if (e.elapsed>1.95 || !p3 || !p3.hints) return;
    if (Math.abs(lunarCourse)>.04) e.guiding=true;
    if (!e.guiding) return;
    ctx.save();
    ctx.globalAlpha=lunarEase(e.elapsed/.24)*(1-lunarEase((e.elapsed-1.5)/.45));
    ctx.translate(Math.round(w*.5),h-44);
    ctx.fillStyle='#081120bb';
    ctx.fillRect(-86,-7,172,39);
    ctx.fillStyle='#668396';
    ctx.fillRect(-54,2,108,1);
    for (var i=-1;i<=1;i++) {
      var pod=LUNAR_PODS[i<0?1:i>0?2:0];
      var active=pod.c===e.site, size=active?7:3;
      ctx.fillStyle=active?LUNAR_COLORS[pod.kind]:'#a9c3d5';
      ctx.fillRect(54*i-(size-1)/2,2-(size-1)/2,size,size);
    }
    lunarText(lunarRegion(e.site).toUpperCase(),0,20,12,'#fff7dc','center');
    ctx.restore();
  }
  function lunarDisplay(left,top,scale) {
    var m=lunar,p=m.rig,w=viewW,h=viewH,narrow=w<780,tiny=w<550;
    var gold='#ffd284',ivory='#fff7dc',steel='#a9c3d5';
    var c=lunarCol(Math.floor((p.x+11)/TILE)),below=Math.round((p.y+PLAYER_H)/TILE-m.top[c]);
    var name=lunarRegion(c);
    var b=lunarReturnRect(), f=narrow?11:13;
    var bearing=lunarBearing();
    ctx.save();
    if (!m.hidden) {
      // A small enamel transceiver. Leave the eastern sky clear for Earth.
      var compact=w<406, plateW=compact?191:tiny?272:318;
      var fuel=Math.max(0,Math.min(1,player.fuel/maxFuel)), low=lunarLowFuel();
      var barW=compact?54:tiny?62:76, barX=65+plateW-barW-12;
      var fuelColor=low?gold:'#a2ecd3';
      ctx.fillStyle='#101c29e6'; roundRect(ctx,65,10,plateW,46,4,true);
      ctx.fillStyle='#e1b365'; ctx.fillRect(65,14,3,38);
      lunarText((compact?'':'MOON  /  ')+name.toUpperCase(),78,24,tiny?10:12,ivory);
      var depth=below<0?-below+' m up':below+' m deep';
      var pilots=m.crew.length+'/3 pilots';
      lunarText(compact?(below<0?-below:below)+' m · '+pilots:depth+' · 1/6 g · '+pilots,78,43,tiny?9:11,steel);
      ctx.fillStyle='#46505e'; ctx.fillRect(barX-12,18,1,30);
      ctx.fillRect(barX,40,barW,6);
      ctx.fillStyle=fuelColor;
      if (fuel) ctx.fillRect(barX,40,Math.ceil(barW*fuel),6);
      lunarText('FUEL',barX,25,tiny?10:11,steel);
      lunarText((fuel?Math.max(1,Math.round(fuel*100)):0)+'%',barX+barW,25,tiny?10:12,fuelColor,'right');

      // Use the sample counter itself unless the player opted into a
      // single label above the cab. The old 8px world text scaled with zoom.
      var mode=window.SluiceOptions && window.SluiceOptions.finds, found=mode==='off'?null:m.pickup;
      if (found && mode==='rig') {
        var fx=(p.x+PLAYER_W/2-left)*scale,fy=(p.y-top)*scale-30;
        if (fy>72 && fy<h-132 && (!isMobile || fx+64<DPAD_CX-DPAD_SIZE*.9)) {
          var text='+'+found.count+' '+LUNAR_ORES[found.k];
          ctx.save();
          ctx.globalAlpha=Math.min(1,found.left*5);
          ctx.font='bold 14px '+UI_FONT; ctx.textAlign='center'; ctx.textBaseline='middle';
          ctx.lineWidth=3; ctx.strokeStyle='#101322'; ctx.strokeText(text,fx,fy);
          ctx.fillStyle='#fff5d7'; ctx.fillText(text,fx,fy); ctx.restore();
          found=null;
        }
      }
      // Samples and the receiver are kept out of the valley inventory.
      var strip=ctx.createLinearGradient(0,h-66,0,h);
      strip.addColorStop(0,'#293846'); strip.addColorStop(.09,'#1a2733'); strip.addColorStop(1,'#0c141e');
      ctx.fillStyle=strip; ctx.fillRect(0,h-66,w,66);
      ctx.fillStyle='#9da8ad'; ctx.fillRect(0,h-66,w,1);
      ctx.fillStyle='#43505b'; ctx.fillRect(0,h-63,w,1);
      var span=Math.min(158,(b.x-18)*(tiny? 0.97:.59)/3);
      for (var i=0;i<3;i++) {
        var k=i+3,x=12+i*span,s=span<95?24:34;
        ctx.imageSmoothingEnabled=false;
        drawLunarSample(k,x,h-33-s/2,s);
        if (span>=95) {
          if (found && k===found.k && span>=133) lunarText('+'+found.count+' '+LUNAR_ORES[k],x+39,h-42,12,ivory);
          else lunarText(LUNAR_ORES[k].toUpperCase(),x+39,h-42,span>115?11:9,steel);
          lunarText(String(m.samples[k]),x+39,h-23,16,LUNAR_COLORS[k]);
          // Five small bulbs, wired to the sky projector on the lander.
          if (span>107) for (var bulb=0;bulb<5;bulb++) {
            ctx.fillStyle=bulb<m.samples[k]?LUNAR_COLORS[k]:'#46505e';
            ctx.fillRect(x+71+bulb*6,h-25,4,5);
          }
        } else lunarText(String(m.samples[k]),x+26,h-32,12,LUNAR_COLORS[k]);
        if (found && k===found.k) {
          if (span<133) lunarText('+'+found.count,x+s/2,h-56,12,ivory,'center');
          ctx.fillStyle=LUNAR_COLORS[k]; ctx.fillRect(x,h-5,span-8,2);
        }
      }
      var x0=span*3+26;
      var signal=bearing && bearing.ore ? LUNAR_ORES[bearing.kind]+'  '+m.samples[bearing.kind]+'/5' : 'Signal';
      var delta=bearing && Math.abs(bearing.x)>=.5 ? Math.round(Math.abs(bearing.x))+' m '+(bearing.x<0?'left':'right') : '';
      var vertical=bearing && Math.abs(bearing.y)>=.5 ? Math.round(Math.abs(bearing.y))+' m '+(bearing.y<0?'up':'down') : '';
      if (!tiny) {
        var tint=bearing?LUNAR_COLORS[bearing.kind]:'#a2ecd3';
        ctx.save(); ctx.translate(x0+16,h-33); ctx.strokeStyle='#546a78'; ctx.lineWidth=1;
        ctx.beginPath(); ctx.arc(0,0,17,0,Math.PI*2); ctx.stroke();
        if (bearing) {
          ctx.rotate(Math.atan2(bearing.y,bearing.x));
          ctx.fillStyle=tint; ctx.beginPath(); ctx.moveTo(12,0);ctx.lineTo(-7,6);
          ctx.lineTo(-3,0);ctx.lineTo(-7,-6);ctx.closePath();ctx.fill();
        } else { ctx.fillStyle=tint; ctx.beginPath(); ctx.arc(0,0,5,0,Math.PI*2); ctx.fill(); }
        ctx.restore();
        lunarText(bearing?signal.toUpperCase():'CREW',x0+44,h-42,10,steel);
        var range=delta && vertical && !narrow?delta+'   /   '+vertical:delta || vertical;
        lunarText(bearing?range:'All aboard',x0+44,h-23,f,tint);
      }
      ctx.fillStyle='#ffcf78'; roundRect(ctx,b.x,b.y,b.w,b.h,4,true);
      ctx.fillStyle='#b27b44'; ctx.fillRect(b.x+2,b.y+b.h-3,b.w-4,2);
      lunarText(tiny?'Home':gpConnected?'B   Return':isMobile?'Go home':'U   Go home',b.x+b.w/2,b.y+(tiny?22:15),f+1,'#242328','center');
      if (!tiny) lunarText('Refuel on Earth',b.x+b.w/2,b.y+32,10,'#242328','center');
      var cue=m.noticeTime>0?m.notice:'';
      if (!saveLastOk) cue='Save failed. Check browser storage.';
      if (!fuel) cue='Out of fuel. Returning to Earth.';
      else if (!cue && low) cue='Low fuel. Head back to Earth.';
      if (!cue && below<-12) cue='Keep flying up to get home';
      if (!cue && upgrades.diveLevel && below<-3 && below>=-12 && m.t<20)
        cue=isMobile||gpConnected?'Hold down to boost toward the surface':'Hold S or Down to boost toward the surface';
      if (!cue && m.t<10 && m.crew.length===0 && Math.abs(bearing.x)<.5)
        cue=isMobile||gpConnected?'Hold down to dig toward the signal':'Hold S or Down to dig toward the signal';
      if (!cue && m.t>=10 && m.t<16 && Math.abs(below)<2 && !lunarPrism()) cue='Lander log   /   Five of each mineral to light the sky';
      if (!cue && m.t<8 && m.crew.length>0 && bearing)
        cue=bearing.ore?'Follow the receiver to finish the lenses':'Follow the signal to another pilot';
      if (!cue && tiny && bearing) cue=signal+'   '+(delta || vertical);
      if (cue) {
        var cx=isMobile?(w-DPAD_SIZE*1.85)/2:w/2;
        var fs=Math.min(f,Math.floor((cx*2-38)/(.61*cue.length)));
        if (fs<10) { fs=10; cx=w/2; }
        ctx.font='bold '+fs+'px '+UI_FONT;
        var width=ctx.measureText(cue).width+24;
        ctx.fillStyle='#101b28ed';roundRect(ctx,cx-width/2,h-112,width,31,4,true);
        lunarText(cue,cx,h-96,fs,gold,'center');
      }
    }
    ctx.restore();
  }

  function drawLunarScene(dt) {
    if (lunar.depart) drawLunarReturn(lunar,dt);
    else drawLunarSurface(dt);
  }
  function drawLunarSurface(dt) {
    var m=lunar, old=ctx;
    ctx=uiTopEnsure()||old;
    ctx.save();
    try {
      var w=viewW,h=viewH;
      ctx.setTransform(dpr,0,0,dpr,0,0);
      ctx.fillStyle='#050817'; ctx.fillRect(0,0,w+1,h+1);
      var altitude=LUNAR_SURFACE*TILE-m.camY;
      var scale=Math.min(worldScale,Math.max(1.15,(h-68)/176));
      var focus=(h-66)*(.636-.13*lunarEase(-altitude/195));
      var e=m.entry, center=w*.5, offset=m.camX-(LUNAR_PAD+.5)*TILE;
      if (m.intro>0) {
        var shot=lunarArrivalCamera(w,h,e,scale,focus);
        scale=shot.scale; center=shot.x; focus=shot.y;
        drawLunarPass(w,h,e,altitude,offset);
      } else drawLunarSky(w,h,offset,altitude,m.skyTime+m.t);
      var left=m.camX-center/scale,top=m.camY-focus/scale;
      var right=left+w/scale,bottom=top+h/scale;
      ctx.save();
      try {
        ctx.scale(scale,scale);ctx.translate(-left,-top);
        // The tracked rig clears the highest rim until the final descent.
        if (!m.intro || e.elapsed>(e.quiet?LUNAR_LAND_TIME*.5:1.95)) lunarTerrain(left,right,top,bottom);
        if (e) drawLunarWash(e.pad+11,e.floor+PLAYER_H,e.elapsed-LUNAR_LAND_TIME,scale);
        lunarDrawRig(dt,left,right,top,bottom);
      } finally { ctx.restore(); }
      if (m.intro && e.quiet) {
        ctx.globalAlpha = 1 - lunarEase(Math.abs(e.elapsed/LUNAR_LAND_TIME-.5)*2);
        ctx.fillStyle='#050817'; ctx.fillRect(0,0,w+1,h+1);
      } else if (!m.intro) {
        ctx.save();
        if (e) ctx.globalAlpha=lunarEase((e.elapsed-LUNAR_LAND_TIME)/.35);
        lunarDisplay(left,top,scale);
        ctx.restore();
      }
      if (m.intro && !e.quiet && !m.hidden) lunarCourseCue(e,w,h);
      if (isMobile && !m.hidden && !m.depart) drawDpad(DPAD_CX,DPAD_CY);
    } finally { ctx.restore(); ctx=old; }
  }
