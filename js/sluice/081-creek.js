  // Everything the player earns belongs to this particular valley.
  var p3 = null, p3Jet = {}, p3Pane = '', p3Nav = true, p3Watch = false;
  var p3Spark = [], p3Loot = null, p3NextHud = 0;
  var P3_TANK_CAPACITIES = [16000, 16000, 25000, 38000], P3_FIRST_FILL = 8500;
  function p3Reset() {
    p4Fan.power=0;_audio.inPool=false;_audio.splashAt=0;
    p3 = { openedStock:[], oreSales:0, shells:0, earned:0, pump:0, recall:0, signal:0, day:1, played:0, archive:[], cistern:0, vent:0, nav:true, hints:true, pumpLearned:false, hold:0 };
    p3Gate=false;p3GateCarry=0;p3GateFlow=0;p3Clock=null;p3Spark.length=0; p3Pane=''; p3Loot=null; p3Watch=false; p3Nav=true;
    p3Jet={armed:false, pointer:null, x:0, y:0, angle:-0.66, pressed:false, carry:0, force:0, cooling:false};
    siphon.capacity = P3_TANK_CAPACITIES[0];
    if (ENABLE_BATH) {
      // A previous keeper left one full wash, a working striker and a bin of coal.
      forgeStock.flint=1; forgeStock.coal=4; bathSiloPut(0,0,9500,20);
    }
    if (worldRainEnabled && rain.climate.first) {
      // Low winter sun through a break in the clouds, with powder still
      // blowing across the pass. Every subsequent front rolls naturally.
      Object.assign(rain.climate,{phase:2,elapsed:9,duration:48+Math.random()*28,kind:'snow',strength:.56,first:false});
      weather.pcp=.32;
      rainWeather();
    }
  }
  function p3Save() {
    if (!p3) return null;
    return Object.assign({},p3,{archive:p3.archive.slice(-24), openedStock:p3.openedStock.slice(), nav:p3Nav});
  }
  function p3Restore(d) {
    // Existing valleys keep the buildings they already had access to.
    if (!d) {p3.oldTown=true;return;}
    p3 = Object.assign(p3,d);
    // Older saves used a switch. A missing or invalid position starts shut.
    p3.vent = d.vent === true ? 1 : Number.isFinite(d.vent) ? Math.max(0, Math.min(1, d.vent)) : 0;
    if(!Number.isSafeInteger(d.oreSales) || d.oreSales<0){p3.oreSales=0;p3.oldTown=true;}
    p3.openedStock=Array.isArray(d.openedStock)?d.openedStock.slice():storeLegacyStock();
    p3Nav = p3.nav !== false; p3Jet.cooling=false;
    siphon.capacity = P3_TANK_CAPACITIES[p3.pump] || P3_TANK_CAPACITIES[0];
  }
  function p3Name(id) {
    if (id >= 16 && typeof migrationName === 'function') return migrationName(id);
    var names=['Pebble','Pip','Mochi','Bramble','Fig','Orbit','Miso','Plum','Biscuit','Orchid','Sprout','Clover','Juniper','Pudding','Poppy','Mallow'];
    if (typeof bathHouse !== 'undefined' && bathHouse && id <= bathHouse.legacyThrough)
      names=['Fig','Pip','Mochi','Plum','Taro','Bramble','Poppy','Miso','Biscuit','Orchid','Sprout','Clover','Juniper','Pudding','Orbit','Mallow'];
    return names[id%names.length]+(id>=names.length ? ' '+(1+Math.floor(id/names.length)) : '');
  }
  function p3GrantShell(n, guest) {
    if (!p3) return;
    p3.shells += n; p3.earned += n;
    if (guest) {
      p3.archive.push({name:p3Name(guest.id),id:guest.id,hue:guest.hue,day:p3.day});
      if(p3.archive.length>24) p3.archive.shift();
    }
    var merge=guest && p3Loot && p3Loot.n && performance.now()-p3Loot.t<1600;
    p3Loot = {name:guest ? (merge?p3Loot.name+' & ':'')+p3Name(guest.id) : '',
      n:guest?(merge?p3Loot.n+1:1):0,t:performance.now(),total:p3.shells};
    if (typeof p3ShowShell==='function') p3ShowShell();
  }
  function p3Town() {
    return Math.abs(player.x-(DECK_CENTER_COL*TILE)) < TILE*29 && player.y> -TILE*14 && player.y<(SKY_ROWS+3)*TILE;
  }
  function p3Welcome() {
    if (!ENABLE_BATH || bathFading || bathMode || !p3Town()) return;
    return bathEnter();
  }
  function p3InviteCandidate() {
    if (!bathsOpenForTrade() || bathGuests.length >= bathGuestCap) return null;
    return siphon.passenger || skySlimes.find(function (s) { return s.age > 1.2 && s.visit !== 'depart'; });
  }
  function p3Invite(quiet) {
    var candidate = p3InviteCandidate();
    if (!candidate) return;
    var carried = candidate === siphon.passenger;
    var guest = carried ? skySlimeHydrate(candidate) : candidate;
    if (!guest || !bathGuestAccept(guest)) return;
    if (carried) siphon.passenger = null;
    else skySlimes.splice(skySlimes.indexOf(guest), 1);
    bathNoticeT = 0;
    // A physical tap already rang the clapper. Only the separate Invite
    // button needs its own cue. An automatic welcome stays quiet.
    if (!quiet) sfxPlay('bath-bell',{gain:.39});
    saveNow('guest-bell');
  }
  var p3Gate=false,p3GateCarry=0,p3GateFlow=0,p3Clock=null;
  function p3Capacity(){return 3600+1500*hollowsFound();}
  function p3WaterCredit(n) {
    if(p3) p3.cistern=Math.min(p3Capacity(),p3.cistern+n);
  }
  function p3AtGate(){
    if(!millOpenForTrade())return false;
    var x = player.x + PLAYER_W / 2;
    return x > sluiceAnchorX() - TILE && x < sluiceOutletX() + TILE * 13 &&
      player.y<(SKY_ROWS+13)*TILE && player.y>(SKY_ROWS-14)*TILE;
  }
  function p3GateTick(dt){
    p3GateFlow=0;
    if(!p3Gate)return;
    if(!p3AtGate() || !p3.cistern){p3Gate=false;return;}
    var x=sluiceOutletX(), y=SKY_ROWS*TILE-46;
    p3GateCarry+=dt*(1070+110*hollowsFound());
    var n=Math.min(p3.cistern,Math.floor(p3GateCarry),125);
    p3GateCarry-=Math.floor(p3GateCarry);
    if(n>0){
      var added=liquidToolEmit(0,n,x,y,0,234);
      if(!added){p3Gate=false;showMsg('Spillway blocked. Try scooping some water first.');return;}
      p3.cistern-=added;
      p3GateFlow=Math.min(1,added/Math.max(1,dt*1700));
    }
  }
  function p3WindClock(target){
    var span=(target-timeOfDay+1)%1;
    p3Clock={distance:span,t:0,span:Math.min(6,Math.max(1,span*16))};
  }
  function p3SkyStep(dt){
    if(!p3Clock)return dt/DAY_CYCLE_SECONDS;
    var w=p3Clock,prev=w.t; w.t=Math.min(1,w.t+dt/w.span);
    if(w.t>=1)p3Clock=null;
    return w.distance*.5*(Math.cos(Math.PI*prev)-Math.cos(Math.PI*w.t));
  }
  function p3Front(kind) {
    if(!worldRainEnabled) {
      worldRainEnabled=worldSnowEnabled=true;
      rain.primed=snow.primed=true;
    }
    var c=rain.climate;
    c.phase=kind==='clear'?0:2; c.kind=kind==='rain'||kind==='storm'?'rain':'snow';
    c.first=false; c.run=1; c.elapsed=kind==='clear'?0:7; c.duration=kind==='clear'?122:85;
    c.storm=kind==='storm'||kind==='squall';
    c.strength=c.storm?1:kind==='rain' ? .78:.67;
    if(kind==='squall')p4CallWind(Math.sign(p4WindSpeed())||1);
    weatherForce=-1; weatherTune.enabled=true;weatherTune.precipMode=0;
    rainWeather();
  }
  function p3Tick(dt) {
    if (!p3 || gameOver || gameWon || gamePaused || shopState!=='closed') return;
    if (typeof bathLandingTick === 'function') bathLandingTick();
    p3.played+=dt;
    p3.hold=Math.max(0,p3.hold-dt);
    if (bathMode) { p3Jet.pointer=null;return; }
    if (typeof valleyTick === 'function') valleyTick(dt);
    p3GateTick(dt);
    hullRepairTick(dt);
    if (p3.recall && p3.hold<=0 && player.fuel<1 && player.y>SKY_ROWS*TILE) p3Recall();
    if (p3.signal) p3Listen(dt);
  }
  function p3Recall() {
    if (seamExtractTiles || !p3.recall || p3.hold>0 || bathMode || !siphonAvailable()) return;
    if (player.y<SKY_ROWS*TILE+2) {showMsg('The line works underground.');return;}
    surfaceSlimeGrabEnd(undefined,true);
    for (var i=0;i<24;i++)p3Burst(player.x+12,player.y+10,'#ffe19a');
    // A return trip should start at the last successful cut, even if
    // there isn't a named chamber in sight. Air rescues keep the old ledge.
    var ledge=valleyLocation();
    if(valley){
      if(ledge.d>1&&ledge.d<=1200&&player.onGround&&valleyFloor(ledge))valley.line=ledge;
      else if(valley.line&&!valleyFloor(valley.line))valley.line=valleyNextLanding(valley.line);
    }
    drilling=null; player.x=(DECK_CENTER_COL+9)*TILE-PLAYER_W/2;
    player.y=SKY_ROWS*TILE-PLAYER_H; player.vx=player.vy=0;
    player.renderX=player.x;player.renderY=player.y;player.thrustSpool=0;
    player.drillGlideT=0;player.drillGlideLockX=player.drillGlideLockY=null;
    cam.snap=true; p3.hold=20;
    for (var j=0;j<30;j++)p3Burst(player.x+12,player.y+10,'#abead8');
    player.fuel=Math.max(12,player.fuel);sfxPlay('teleport',{gain:.76});showMsg('Winched home with the full load.');
  }
  function p3ToggleJet(quiet) {
    if (!siphonAvailable() || siphon.dump) return;
    if(!p3.pump) {
      if(!millOpenForTrade())showMsg(millClosedHint());
      else if(!storeAvailable('pump'))showMsg(storePartHint('pump','Hydrojet'));
      else if(atStoreCounter())storeBrowse('rig','pump');
      return;
    }
    siphon.equipped=false;siphonStop();p3Jet.armed=!p3Jet.armed;p3Jet.pointer=null;
    p3Jet.x=viewW*.65;p3Jet.y=viewH*.19;p3Jet.angle=-0.62;
    if(!quiet)sfxPlay('ui-click');
  }
  function p3JetTick(dt) {
    if (!p3) return;
    var j=p3Jet;
    if (!siphonAvailable() || siphon.equipped) {j.pointer=null; j.armed=false;}
    if (!j.armed) return;
    var x=player.x+PLAYER_W*.5,y=player.y+5;
    var target=Math.atan2(j.y/worldScale+cam.y-y,j.x/worldScale+cam.x-x);
    j.angle+=Math.atan2(Math.sin(target-j.angle),Math.cos(target-j.angle))*(1-Math.exp(-19*dt));
    var q=Math.cos(j.angle),v=Math.sin(j.angle), type=siphon.selected;
    var active=j.pointer!==null && !siphon.dump;
    if (siphon.tank[type]<=0 && siphonTotal()) {siphonCycle();type=siphon.selected;}
    j.force+=(+(active && siphon.tank[type]>0)-j.force)*(1-Math.exp(-19*dt));
    if (!active || !siphon.tank[type]) return;
    var cold=j.cooling&&type===0&&p3.pump>=2;
    var pressure=[0,490,625,820][p3.pump],rate=[0,1240,1840,3350][p3.pump];
    var x1=x+q*18,y1=y+v*18;
    j.carry+=dt*rate;
    var count=Math.min(Math.floor(j.carry),siphon.tank[type],190);
    j.carry-=Math.floor(j.carry);
    if(!count||!liquidLineClear(x,y,x1,y1))return;
    var n=liquidToolEmit(cold?5:type,count,x1,y1,player.vx*.55+q*pressure,player.vy*.55+v*pressure);
    if (n) {
      // The dev water jet and chiller keep spraying without filling the
      // remaining Scoop space or undoing a deliberate dump.
      if (!devMode || type !== 0) siphon.tank[type]-=n;
      siphon.flow=n;
      if (p3.pump===3) {
        player.vx-=q*n*.064;
        // A full jet can lift the cab in free air. A blocked nozzle
        // provides no thrust. Normal travel and liquid impulses stay put.
        player.vy-=v*n*(v>0?.335:.09);
      }
      var last=0;
      for(var z=14;z<110;z+=12) {if(liquidWorldSolidAt(x+q*z,y+v*z)) break; last=z;}
      if(last>18) {
        skySlimes.forEach(function(s) {
          var dx=s.x-x,dy=s.y-y;
          if (Math.abs(dx*v-dy*q)>s.r+5 || dx*q+dy*v<0 || dx*q+dy*v>last+s.r) return;
          s.vx+=n*q*.34;s.vy+=n*v*.34; s._interactT=1; s.settled=false;
        });
      }
    }
  }
  function p3Burst(x,y,color) {
    if(p3Spark.length>75)return;
    var a=Math.random()*6.28,s=18+Math.random()*66;
    p3Spark.push({x:x,y:y,vx:s*Math.cos(a),vy:s*Math.sin(a),color:color,t:performance.now()});
  }
  function p3Listen(dt) {
    if(Math.random()>dt*16 || player.y<SKY_ROWS*TILE || typeof hollowsNext!=='function')return;
    var h=hollowsNext();if(!h)return;
    var dx=h.x-player.x-12,dy=h.y-player.y-12,d=Math.hypot(dx,dy)||1;
    if(d<16)return;
    var px=player.x+12+dx/d*42,py=player.y+10+dy/d*42;
    p3Burst(px,py,'#89f8dd');
    var b=p3Spark[p3Spark.length-1]; b.vx=dx/d*58;b.vy=dy/d*58;
  }
  function p3Nameplate() {
    var mx=mouseCursor.x/worldScale+cam.x, my=mouseCursor.y/worldScale+cam.y;
    var b=surfaceSlimeGrip && surfaceSlimeGrip.body, tag, x, y;
    if(!b)for(var i=jelloBodies.length-1;i>=0;i--){
      var q=jelloBodies[i];
      if(q.surfaceSlime && mx>=q.bboxL && mx<=q.bboxR && my>=q.bboxT && my<=q.bboxB && jelloPointInRing(q,mx,my)){b=q;break;}
    }
    if(b&&b.surfaceSlime){
      x=b.cx; y=b.bboxT;tag=p3Name(b.surfaceSlime.id);
    }else for(var a=0;a<skySlimes.length;a++){
      var s=skySlimes[a];
      if(Math.hypot(mx-s.x,my-s.y)<s.r){x=s.x;y=s.y-s.r;tag=p3Name(s.id);break;}
    }
    var face=mouseCursor.face;
    if(!tag && face && !siphon.equipped && !p4Fan.power && !isMobile && !lunarActive){
      if(face.r!==Math.floor(my/TILE)||face.c!==Math.floor(mx/TILE))mouseCursor.face=null;
      else if(face.r>=SKY_ROWS && performance.now()-face.at>190 && litRingHit(face.r,face.c,1)){
        var unit=world[face.r]&&world[face.r][face.c];
        if(unit&&cargoUnitValue(unit)>0){
          tag=oreQuote(unit);
          x=(face.c+.5)*TILE;y=face.r*TILE;
          if((y-cam.y)*worldScale<85)y+=TILE+46/worldScale;
        }
      }
    }
    if(!tag)return;
    ctx.save();ctx.translate(x,y);ctx.scale(1/worldScale,1/worldScale);
    ctx.font='bold 12px '+UI_FONT;ctx.textAlign='center';ctx.textBaseline='middle';
    var w=ctx.measureText(tag).width+24;
    var px=(x-cam.x)*worldScale;
    ctx.translate(Math.min(viewW-w/2-6,Math.max(w/2+6,px))-px,0);
    ctx.fillStyle='#132324ed';roundRect(ctx,-w/2,-35,w,24,4,true);
    ctx.fillStyle=b?'#9ffad9':'#ffdc99';ctx.fillText(tag,0,-22);ctx.restore();
  }
  function p3WorldDraw() {
    if (!p3 || bathMode || !player) return;
    var j=p3Jet,t=performance.now();
    if (player.hull < getMaxHull() || player.repairedUntil > p3.played) {
      var deck = DECK_ROW * TILE, cx = (nearestTownStationCol() + .5) * TILE;
      if (deck >= cam.y && deck <= cam.y + screenH && cx + SHOP_HALF_W >= cam.x && cx - SHOP_HALF_W <= cam.x + screenW) {
        var seam = combatReduceMotion ? 11 : 11 + 5 * Math.sin(p3.played * 6);
        var contact = hullRepairing() ? cabWorldPoint(seam, 13) : null;
        drawRepairBay(cx, deck, player.hull / getMaxHull(), contact, p3.played);
      }
    }
    p4FanDraw();
    if(!p3Watch&&!j.armed&&!p3Pane) p3Nameplate();
    ctx.save();
    if (j.armed && p3.pump) {
      ctx.translate(player.x+PLAYER_W/2,player.y+5);ctx.rotate(j.angle);
      var c=j.cooling?'#e0f5ff':liquidCatalog[siphon.selected].color;
      ctx.fillStyle='#1a2023';ctx.fillRect(2,-4,17,8);
      ctx.fillStyle='#d68a4d';ctx.fillRect(2,-3,16,6);ctx.fillStyle='#f8d693';ctx.fillRect(2,-3,16,1.4);
      ctx.fillStyle='#213034';ctx.fillRect(13,-4,4,8);
      ctx.fillStyle=c;ctx.fillRect(7,-2,6,3);
      ctx.fillStyle='#162327';ctx.beginPath();ctx.arc(0,0,5,0,Math.PI*2);ctx.fill();
      ctx.fillStyle=c;ctx.beginPath();ctx.arc(0,0,2,0,Math.PI*2);ctx.fill();
      ctx.globalAlpha=.58;
      for(var n=0;n<6;n++) {ctx.fillRect(26+n*11, n*n*.15,2,1.5);}
    }
    ctx.restore();
    if(p3Spark.length) {
      ctx.save();ctx.globalCompositeOperation='lighter';
      for(var i=p3Spark.length-1;i>=0;i--){
        var b=p3Spark[i],age=(t-b.t)/1000;
        if(age>.72){p3Spark.splice(i,1);continue;}
        ctx.globalAlpha=1-age/.72;ctx.fillStyle=b.color;ctx.fillRect(b.x+b.vx*age,b.y+b.vy*age+18*age*age,2,2);
      }
      ctx.restore();
    }
  }
