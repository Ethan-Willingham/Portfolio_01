  // Valley encounters. The optional old turret course has its own arena and rules.
  var WATCH_FIRST=34, WATCH_FALL=110, WATCH_LIMIT=12;
  var watch, watchRun, watchPlan, watchTab='rig', watchPick=0;
  function watchPracticeURL(){
    return typeof location!=='undefined' && /[?&]patrol=1(?:&|$)/.test(location.search);
  }
  var watchPractice=watchPracticeURL();
  function watchClearRun(){
    watchRun={time:0,fx:[],grace:2,cut:0,arm:0,press:0,held:false,aim:0,reach:0,
      notice:'',noticeT:0,noticeTone:'',near:0,close:null,auto:0,pulse:0,kick:0};
    watchPlan=null;
    watchPathReset();
  }
  function watchReset(){
    watch={seen:false,sky:false,plates:0,kills:0,guard:0,serial:1,deep:0,next:WATCH_FIRST,
      nest:0,fall:0,second:0,side:1,warn:0,foes:[],towers:[],roster:[],deployed:0,defended:0};
    watchClearRun();watchTab='rig';watchPick=0;
    watchRun.preview=watchPractice?.65:0;
  }
  // Save the journey, not cached routes, hit particles or transient input.
  function watchSave(){
    if(!watch||(!watch.seen&&!watch.roster.length))return null;
    var clean=Object.assign({},watch,{foes:[],towers:[]});
    watch.foes.forEach(function(e){
      if(e.hp>0)clean.foes.push({kind:e.kind,id:e.id,x:e.x,y:e.y,vx:e.vx,vy:e.vy,dir:e.dir,
        hp:e.hp,maxHp:e.maxHp,sky:e.sky,fromSky:e.fromSky,spawn:e.spawn,face:e.site?e.site.face:0,intro:!!e.intro,
        falling:e.clinging===false,soak:e.soak||0,age:e.age});
    });
    watch.towers.forEach(function(t){
      clean.towers.push({x:t.x,y:t.y,id:t.id,kind:t.kind,crew:t.crew,down:t.down});
    });
    return clean;
  }
  function watchRestore(data){
    watchReset();
    if(!data)return;
    var w=watch;
    w.seen=!!data.seen;w.sky=!!data.sky;
    ['kills','plates','guard','serial','deep','next','deployed','defended'].forEach(function(k){
      if(Number.isSafeInteger(data[k])&&data[k]>=0)w[k]=Math.min(1e8,data[k]);
    });
    w.guard=Math.min(3,w.guard);
    ['nest','fall','second','warn'].forEach(function(k){
      if(Number.isFinite(data[k]))w[k]=Math.max(0,Math.min(240,data[k]));
    });
    w.side=data.side<0?-1:1;
    function inside(e){
      return e&&Number.isFinite(e.x+e.y)&&e.x>0&&e.x<COLS*TILE&&e.y>-1000&&e.y<TOTAL_ROWS*TILE;
    }
    function list(x,n){return Array.isArray(x)?x.slice(0,n):[];}
    w.roster=list(data.roster,120).map(watchCrewRecord).filter(Boolean);
    var aboard=new Set();
    list(data.towers,WATCH_LIMIT).forEach(function(a){
      if(!inside(a)||!Number.isSafeInteger(a.id)||!['coil','bell'].includes(a.kind))return;
      var crew=watchCrewRecord(a.crew);
      if(crew&&aboard.has(crew.id))crew=null;
      if(crew)aboard.add(crew.id);
      w.towers.push({kind:a.kind,id:a.id,x:a.x,y:a.y,crew:crew,down:a.down>>>0,cd:.2});
      w.serial=Math.max(w.serial,a.id+1);
    });
    var serial=w.serial;
    list(data.foes,12).forEach(function(a){
      if(!inside(a)||!['roach','skitter','brute'].includes(a.kind)||!(a.hp>0))return;
      // Retain position, progress and route when loading the earlier roster.
      var e=watchSpawn(a.x,a.y,!!a.sky,a.dir);
      if(!e)return;
      if(Number.isSafeInteger(a.id)&&a.id>0)e.id=a.id;
      e.fromSky=!!(a.fromSky||a.sky||a.kind!=='roach');
      serial=Math.max(serial,e.id+1);
      if(a.kind==='roach')e.maxHp=Math.min(90,a.maxHp>>>0||e.maxHp);
      e.hp=Math.min(e.maxHp,a.hp);e.age=Number.isFinite(a.age)?a.age:0;
      if(a.falling)e.clinging=false;
      if(Number.isFinite(a.soak))e.soak=Math.max(0,Math.min(3.2,a.soak));
      if(a.spawn>0&&!e.fromSky&&Number.isInteger(a.face)&&a.face){
        var site=watchBurrowSite(Math.floor(e.y/TILE),Math.floor(e.x/TILE),a.face);
        if(site){
          watchAttach(e,site,Math.min(WATCH_EMERGE,a.spawn));
          e.intro=!!a.intro;
        }
      }
      e.recover=.8;
      if(Number.isFinite(a.vx+a.vy)){e.vx=a.vx;e.vy=a.vy;}
    });
    w.serial=serial;
    if(w.warn>0)watchNote('Something else is falling from the sky.',w.warn,'danger');
  }
  function watchNote(text,duration,tone){
    watchRun.notice=text;watchRun.noticeT=duration;watchRun.noticeTone=tone||'';
  }
  function watchFX(kind,x,y,u,v,tint,life,word){
    if(watchRun.fx.length>=112)watchRun.fx.shift();
    watchRun.fx.push({kind:kind,x:x,y:y,u:u,v:v,tint:tint,left:life,life:life,word:word});
  }
  function watchBurst(x,y,color,n){
    for(var i=0;i<n;i++){
      var a=Math.random()*6.283,s=34+Math.random()*71;
      watchFX('chip',x,y,Math.cos(a)*s,Math.sin(a)*s-28,i%3===0?'#ffdd98':color,.18+.28*Math.random());
    }
  }
  function watchClear(x,y,tx,ty){
    // Supercover the segment so the gun cannot clip through a diagonal corner.
    var c=Math.floor(x/TILE),r=Math.floor(y/TILE),col=Math.floor(tx/TILE),row=Math.floor(ty/TILE);
    var dx=tx-x,dy=ty-y,sx=dx>0?1:-1,sy=dy>0?1:-1;
    var ax=dx?TILE/Math.abs(dx):Infinity,ay=dy?TILE/Math.abs(dy):Infinity;
    var ux=dx?((c+(sx>0?1:0))*TILE-x)/dx:Infinity,uy=dy?((r+(sy>0?1:0))*TILE-y)/dy:Infinity;
    if(tileAt(r,c))return false;
    for(var n=0;n<32&&(c!==col||r!==row);n++){
      if(Math.abs(ux-uy)<1e-7){
        if(tileAt(r,c+sx)||tileAt(r+sy,c))return false;
        c+=sx;r+=sy;ux+=ax;uy+=ay;
      }else if(ux<uy){c+=sx;ux+=ax;}else{r+=sy;uy+=ay;}
      if(tileAt(r,c))return false;
    }
    return c===col&&r===row;
  }
  function watchNearest(x,y,range,ignore){
    var best=null,d=range*range;
    for(var i=0;i<watch.foes.length;i++){
      var e=watch.foes[i];
      if(e.hp<=0||e.spawn>0||e===ignore)continue;
      var dx=e.x-x,dy=e.y-y,ds=dx*dx+dy*dy;
      if(ds<=d&&watchClear(x,y,e.x,e.y)){best=e;d=ds;}
    }
    return best;
  }
  function watchSpawn(x,y,sky,dir){
    if(watch.foes.length>=10||!Number.isFinite(x+y))return null;
    var hp=2+Math.min(9,Math.floor(watch.deep/120));
    var e={id:watch.serial++,kind:'roach',fromSky:sky,x:x,y:y,vx:sky?dir*34:0,vy:sky?130:0,dir:dir<0?-1:1,
      angle:sky?1.57:dir<0?Math.PI:0,stride:0,sky:sky,spawn:0,wind:0,hit:0,
      stun:0,slow:0,age:0,recover:0,hp:hp,maxHp:hp};
    watch.foes.push(e);
    return e;
  }
  var WATCH_EMERGE=1.68;
  function watchAttach(e,site,duration){
    e.site=site;e.spawn=duration;
    e.x=site.x+site.nx*watchFoeRadius();e.y=site.y+site.ny*watchFoeRadius();
    e.angle=Math.atan2(site.ty,site.tx);
    e.clinging=true;e.nx=site.nx;e.ny=site.ny;
    e.dir=site.face>0?1:-1;
  }
  function watchBurrow(x,y){
    var r=Math.floor(y/TILE),c=Math.floor(x/TILE);
    var face=watchPickBank(r,c);
    if(!face||tileAt(r,c))return null;
    var n=watchNormals[face-1];
    if((player.y+PLAYER_H/2-y)*n[0]-(player.x+PLAYER_W/2-x)*n[1]<0)face=-face;
    var e=watchSpawn(x,y,false,1);
    if(e)watchAttach(e,watchBurrowSite(r,c,face),WATCH_EMERGE);
    return e;
  }
  function watchDigOut(e,dt){
    var site=e.site;
    e.spawn=Math.max(0,e.spawn-dt);
    if(!site)return;
    if(!getTileObj(site.r,site.c)){
      // Cutting away the lip frees the creature immediately.
      e.site=null;e.spawn=0;e.clinging=false;return;
    }
    var t=WATCH_EMERGE-e.spawn;
    if(typeof watchEarthBurst==='function'){
      if(t>=.22&&t-dt<.22)watchEarthBurst(site,0);
      if(t>=.74&&t-dt<.74)watchEarthBurst(site,1);
      if(t>=1.19&&t-dt<1.19)watchEarthBurst(site,2);
    }
    if(e.spawn===0){
      if(watchRun.fx.length<112)watchRun.fx.push({kind:'lip',x:site.x,y:site.y,site:site,left:.72,life:.72});
      e.site=null;
    }
  }
  // A single bell wave can hit an entire group. Keep the incoming bite
  // distinct from a discharge, a shell hit and a plate falling into the cab.
  // Timers live on the transient encounter, not on each target or in a save.
  function watchSound(slot, key, x, y, gain, rate, gap, delay){
    var run=watchRun;
    if(run[slot]>run.time)return;
    var distance=Math.hypot(x-player.x,y-player.y);
    var close=Math.max(0,Math.min(1,(395-distance)/310));
    if(close<.04)return;
    run[slot]=run.time+gap;
    sfxPlay(key,{pan:sfxPanAt(x),gain:gain*close,rate:rate,delay:delay||0});
  }
  function watchHit(e,dmg,x,y,source,tower){
    if(!e||e.hp<=0)return;
    e.hp=Math.max(0,e.hp-dmg);e.hit=.14;e.wound=1.3;
    var local=Math.abs(e.x-player.x)<450&&Math.abs(e.y-player.y)<340;
    var split=!e.hp&&(source==='drill'||source==='water');
    if(local&&!split){
      watchBurst(e.x,e.y,'#79513d',e.hp?4:12);
      watchSound('hitAt',e.hp?'enemy-hit':'obstacle-hit',e.x,e.y,
        e.hp ? .42 : .51,1-.18*(e.wet||0),.075);
    }
    if(e.hp){
      if(source==='drill'||source==='bell'||source==='blast'){
        e.stun=source==='bell'?.36:.13;e.wind=0;
        watchPush(e,e.x-x,e.y-y,source==='blast'?27:13);
      }
      return;
    }
    var amount=e.fromSky?2:1;
    watch.plates+=amount;watch.kills++;
    if(tower){tower.down++;watch.defended++;}
    if(local&&split)watchBreak(e,source,x,y,amount);
    else if(local){
      watchFX('loot',e.x,e.y-12,0,-19,'#ffdfa5',1.32,'+'+amount+(amount===1?' plate':' plates'));
      watchSound('plateAt','sluice-pan',e.x,e.y,.55,.86,.14,.108);
    }
    if(watch.kills===1&&!watch.warn)watchNote('First plate recovered. Open Defenses to see what it makes.',4.5);
    else if(!local&&tower&&watchRun.noticeT<=0)watchNote(p3Name(tower.crew.id)+' stopped an intruder   ·   +'+amount+(amount===1?' plate':' plates'),2.8);
    watchRun.dirty=true;
  }
  function watchPush(e,dx,dy,amount){
    var d=Math.hypot(dx,dy)||1;
    var x=e.x,y=e.y;
    for(var j=0;j<amount;j+=3){
      var step=Math.min(3,amount-j)/d;
      watchSlide(e,dx*step,dy*step,watchFoeRadius(e));
    }
    if(e.clinging&&((e.x-x)*e.nx+(e.y-y)*e.ny>.01))e.clinging=false;
  }
  function watchBlast(x,y,large){
    if(!watch||!watch.seen||bathMode||lunarActive)return;
    var range=large?TILE*3.25:TILE*1.85;
    watch.foes.forEach(function(e){
      if(e.hp>0&&Math.hypot(x-e.x,y-e.y)<range&&watchClear(x,y,e.x,e.y))
        watchHit(e,large?24:9,x,y,'blast');
    });
  }
  function watchWarn(){
    watch.sky=true;watch.warn=5;watch.fall=0;watchRun.dirty=true;
    watchNote('Those aren’t bath seekers. Something else is falling from the sky.',5,'danger');
    sfxPlay('danger-sting',{gain:.68});
  }
  function watchArrival(side){
    var shaft=watchShaftX();
    if(shaft==null)return false;
    var start=shaft+side*TILE*(8+Math.random()*3);
    start=Math.max(TILE*1.5,Math.min((COLS-1.5)*TILE,start));
    return !!watchSpawn(start,SKY_ROWS*TILE-388,true,-side);
  }
  function watchSchedule(dt,depth){
    var w=watch;
    if(depth>=WATCH_FIRST&&w.nest<=0&&(depth>=w.next||w.next===0)){
      // Frame the first dig below the HUD even if the rig finishes another
      // tile on the way down. Large open chambers may only have a distant bank.
      var point=!w.seen&&watchCrawlPoint(isMobile?3:4,4);
      if(!point)point=watchCrawlPoint(4,7);
      var burrowing=point&&watchBurrow(point.x,point.y);
      if(burrowing){
        w.next=depth+14+Math.floor(Math.random()*9);
        w.nest=10;
        if(!w.seen){
          burrowing.intro=true;
          w.seen=true;watchRun.dirty=true;
        }
      }else w.nest=.6;
    }
    if(!w.seen){w.nest=Math.max(0,w.nest-dt);return;}
    if(!w.sky&&depth>=WATCH_FALL&&bathsOpenForTrade()&&w.warn===0)watchWarn();
    if(w.warn>0){
      w.warn=Math.max(0,w.warn-dt);
      if(!w.warn)w.fall=0;
    }
    if(w.second>0){
      w.second=Math.max(0,w.second-dt);
      if(!w.second)watchArrival(-w.side);
    }
    if(watchPractice&&w.sky&&!w.warn&&w.fall>0&&w.fall-dt<=5)watchWarn();
    if(w.sky&&!w.warn&&!w.second&&(depth>0||watchPractice)){
      w.fall-=dt;
      if(w.fall<=0&&w.foes.length<7){
        w.side=Math.random()<.5?-1:1;
        if(watchArrival(w.side)){
          w.second=1.45+Math.random()*1.4;
          w.fall=watchPractice?32:Math.max(32,83-w.deep*.052)+Math.random()*14;
          if(watchRun.noticeT<=0)watchNote('Two heat trails over the valley',3,'danger');
        }else w.fall=3;
      }
    }
    // Fresh rock brings an encounter sooner. Revisiting an old cut still
    // offers occasional salvage, without filling a shaft while the rig parks.
    if(depth>=WATCH_FIRST){
      w.nest-=dt;
      if(w.nest< -Math.max(17,48-depth*.04)&&w.foes.length<3)w.next=0;
    }
  }


  function watchBite(e,x,y,dt){
    var dx=x-e.x,dy=y-e.y,d=Math.hypot(dx,dy);
    if(e.sky||e.stun>0||e.clinging===false){e.wind=0;return;}
    if(e.wind>0){
      e.wind=Math.max(0,e.wind-dt);
      if(!e.wind){
        e.recover=1.65;
        if(d<24&&watchRun.grace<=0&&!roverMode&&watchClear(e.x,e.y,x,y)){
          var loss=6+Math.floor(watch.deep/95);
          player.hull=Math.max(0,player.hull-loss);watchRun.grace=.94;
          damageFlashT=Math.max(damageFlashT,.29);sfxPlay('hull-hit',{gain:.7,pan:sfxPanAt(x)});
          watchFX('loot',x,y-13,0,-25,'#ff906f',.86,'−'+loss+' hull');
          if(!player.hull)endGame({type:'swarm',foe:e.kind});
        }
        watchPush(e,-dx,-dy,16);
      }
      return;
    }
    if(e.recover<=0&&d<=20&&watchClear(e.x,e.y,x,y)){
      e.wind=.55;
      if(!e.clinging)e.angle=Math.atan2(dy,dx);
      watchSound('biteAt','watch-bite',e.x,e.y,.76,1-.16*(e.wet||0),.16);
    }
  }
  function watchApproach(dt,x,y){
    var list=watch.foes;
    for(var i=0;i<list.length;i++){
      var e=list[i];e.age+=dt;
      e.slow=Math.max(0,e.slow-dt);e.hit=Math.max(0,e.hit-dt);e.wound=Math.max(0,(e.wound||0)-dt);e.recover=Math.max(0,e.recover-dt);
      e.stun=Math.max(0,e.stun-dt);
      if(e.hp<=0)continue;
      if(e.spawn>0){
        watchDigOut(e,dt);
        if(!e.spawn&&e.intro){
          e.intro=false;
          watchNote(isMobile?'A tunnel roach! Hold Drill as it closes in.':'A tunnel roach! Hold E to turn the cutter on it.',4.3,'danger');
          sfxPlay('danger-sting',{gain:.52,rate:1.16});
        }
        continue;
      }
      var wetSpeed=typeof watchWetTick==='function'?watchWetTick(e,dt):1;
      if(e.hp<=0)continue;
      var speed=23*wetSpeed*(e.slow>0?.31:1);
      if(e.stun>0||e.wind>0||Math.hypot(e.x-x,e.y-y)<=15)speed=0;
      for(var j=0;speed>0&&j<i;j++){
        var other=list[j];
        if(other.hp>0&&!other.spawn&&Math.hypot(e.x-other.x,e.y-other.y)<17&&
           Math.hypot(other.x-x,other.y-y)<Math.hypot(e.x-x,e.y-y))speed=0;
      }
      // A stationary roach still loses its footing if its tile is mined.
      watchMoveFoe(e,dt,speed);
      // A real jet of air can buy room to escape or let a fuse burn down.
      if(p4Fan.power>0&&!e.sky){
        var push=p4FanForce(e.x,e.y);
        if(push>.08){watchPush(e,p4Fan.dx,p4Fan.dy,push*420*dt);e.slow=.3;}
      }
    }
  }
  function watchArc(x,y,e,color,damage,from,tower){
    // Draw the discharge from the instrument. Occlusion and knockback
    // use its home cell even when the muzzle recoils.
    var ox=x,oy=y;
    if(from==='coil'){
      var low=tileAt(Math.floor(y/TILE)-1,Math.floor(x/TILE));
      oy-=low?8:21;
      ox+=Math.cos(tower.aim)*11;oy+=Math.sin(tower.aim)*(low?7:11);
    }else if(from==='rig'&&watchRun.lock===e)oy=player.y+3;
    watchFX('arc',ox,oy,e.x,e.y,color,.17);
    watchHit(e,damage,x,y,from,tower);
  }
  function watchRange(t){return t.kind==='coil'?224:120;}
  function watchFire(dt,x,y){
    var run=watchRun,w=watch;
    // The rig is silent and stowed except during a lock inside its own reach.
    run.auto=Math.max(0,run.auto-dt);run.pulse=Math.max(0,run.pulse-dt);
    run.lock=null;
    if(w.guard){
      var target=watchNearest(x,y,100+32*w.guard);
      if(target){
        run.lock=target;
        if(!run.auto){
          run.auto=[0,1.05,.83,.58][w.guard];run.pulse=.18;
          var second=w.guard>1&&watchNearest(target.x,target.y,104,target);
          watchArc(x,y,target,'#a4f6ed',[0,2,3,5][w.guard],'rig');
          if(second)watchArc(target.x,target.y,second,'#98f4f8',w.guard,'rig');
          if(w.guard===3)target.slow=.67;
          watchSound('coilAt','watch-coil',x,y,.54,1.13,.085);
        }
      }
    }
    for(var i=0;i<w.towers.length;i++){
      var t=w.towers[i];
      t.cd=Math.max(0,(t.cd||0)-dt);t.fire=Math.max(0,(t.fire||0)-dt);
      if(!t.crew||!w.foes.length)continue;
      var range=watchRange(t);
      var prey=watchNearest(t.x,t.y,range);
      if(!prey)continue;
      t.aim=Math.atan2(prey.y-t.y,prey.x-t.x);
      if(t.cd>0)continue;
      var coil=t.kind==='coil';
      t.cd=coil?.67:1.64;t.fire=.34;
      var hue='hsl('+t.crew.hue+',90%,76%)';
      if(coil){
        watchArc(t.x,t.y,prey,hue,4,'coil',t);
      }else{
        watchFX('wave',t.x,t.y,range,0,hue,.48);
        for(var j=0;j<w.foes.length;j++){
          var foe=w.foes[j];
          if(foe.hp>0&&!foe.spawn&&Math.hypot(foe.x-t.x,foe.y-t.y)<=range&&watchClear(t.x,t.y,foe.x,foe.y)){
            foe.slow=1.8;
            watchHit(foe,6,t.x,t.y,'bell',t);
          }
        }
      }
      if(coil)watchSound('coilAt','watch-coil',t.x,t.y,.45,.91,.085);
      else watchSound('bellAt','bath-bell',t.x,t.y,.37,.73,.31);
    }
  }
  function watchIntent(){
    return watchRun&&(watchRun.press>0||watchRun.held||keys.e||keys.E);
  }
  function watchCutter(dt,x,y){
    var run=watchRun;
    run.kick=Math.max(0,run.kick-dt);
    run.cut=Math.max(0,run.cut-dt);run.arm=Math.max(0,run.arm-dt);
    if(siphonMounted()){
      run.arm=run.impact=run.press=0;
      run.target=null;
      return;
    }
    var e=watchNearest(x,y,47);
    if(e&&!run.cut&&!roverMode&&player.fuel>0){
      var dx=e.x-x,dy=e.y-y;
      var left=keys.a||keys.A||keys.ArrowLeft||dpad.left;
      var right=keys.d||keys.D||keys.ArrowRight||dpad.right;
      var below=keys.s||keys.S||keys.ArrowDown||dpad.down;
      var above=keys.w||keys.W||keys.ArrowUp||keys[' ']||dpad.up;
      var force=(right?1:0)-(left?1:0), vertical=(below?1:0)-(above?1:0);
      var ram=dx*force+dy*vertical>Math.hypot(dx,dy)*.62&&Math.hypot(dx,dy)<34;
      if(watchIntent()||ram){
        if(keys.e||keys.E)run.fighting=true;
        run.cut=.42-.026*upgrades.drillLevel;run.arm=.24;
        if(!drilling&&Math.abs(dx)>7)player.dir=dx>0?1:-1;
        var side=dx-player.dir*6.8,height=dy-2.2;
        run.target=e;run.reach=Math.min(40,Math.max(12,Math.hypot(side,height)-5));
        run.aim=Math.atan2(height,side);
        run.impact=.076;
        // The arm can miss. Reserve the actual crack for watchHit.
        sfxPlay('drill-spinup',{gain:.53,rate:1.09});
      }
    }
    if(run.impact>0){
      run.impact=Math.max(0,run.impact-dt);
      var t=run.target;
      if(!run.impact&&t&&t.hp>0&&Math.hypot(t.x-x,t.y-y)<55&&watchClear(x,y,t.x,t.y)){
        var cost=.07;
        player.fuel=Math.max(0,player.fuel-cost);
        watchHit(t,1+upgrades.drillLevel,x,y,'drill');
      }
    }
    run.press=Math.max(0,run.press-dt);
  }
  function watchSwing(a,dt){
    if(!watchRun||watchRun.arm<=0||lunarActive||gameOver)return false;
    var r=watchRun;
    var phase=1-r.arm/.24;
    a.stroke=null;
    a.angle+=drillAngleDelta(a.angle,r.aim)*(1-Math.exp(-49*dt));
    a.extension=.82;a.reach=8+(r.reach-8)*Math.min(1,phase*4,(1-phase)*2.7);
    // The drum labours for the first few teeth, then breaks through and
    // springs back. Only the arm recoils. The vehicle and world keep moving.
    var torque=1;
    if(r.kick>0){
      var t=.154-r.kick;
      var bite=Math.min(1,t/.042),release=Math.min(1,Math.max(0,(t-.07)/.05));
      a.reach+=(-2.2*bite+6.4*release)*Math.min(1,r.kick/.038);
      torque=.45+1.25*release;
    }
    a.withdraw=0;spinDrill((34+upgrades.drillLevel*3)*torque,dt);
    return true;
  }
  function watchTick(dt){
    if(!watch||!player||!(dt>0)||lunarActive||bathMode||bathFading||gamePaused||gameOver||gameWon||p3Pane||
      shopState!=='closed'||cargoManifestOpen||ledgerOpen||softPlayEnabled||bathPreview||ENABLE_COMBAT)return;
    var run=watchRun,w=watch;
    if(run.preview>0){
      run.preview=Math.max(0,run.preview-dt);
      if(!run.preview)watchStartPractice();
    }
    if(!(keys.e||keys.E))run.fighting=false;
    var x=player.x+PLAYER_W/2,y=player.y+PLAYER_H/2;
    var depth=Math.max(0,Math.floor((player.y+PLAYER_H+.3)/TILE-SKY_ROWS));
    if(!w.seen&&depth<WATCH_FIRST)return;
    run.time+=dt;w.deep=Math.max(w.deep,depth);
    run.grace=Math.max(0,run.grace-dt);run.noticeT=Math.max(0,run.noticeT-dt);
    watchPathTick(dt,x,y);
    watchSchedule(dt,depth);
    watchApproach(dt,x,y);
    watchCutter(dt,x,y);
    watchFire(dt,x,y);
    run.close=null;run.near=Infinity;
    for(var i=w.foes.length-1;i>=0;i--){
      var e=w.foes[i];
      if(e.hp<=0||e.age>205||e.y>TOTAL_ROWS*TILE){w.foes.splice(i,1);continue;}
      var d=Math.hypot(e.x-x,e.y-y);
      if(d<run.near){run.near=d;run.close=e;}
      if(e.spawn<=0)watchBite(e,x,y,dt);
      if(gameOver)break;
    }
    for(i=run.fx.length-1;i>=0;i--){
      var f=run.fx[i];f.left-=dt;
      if(f.left<=0){run.fx.splice(i,1);continue;}
      if(f.kind==='break')watchBreakStep(f,dt);
      if(f.kind==='chip'||f.kind==='loot'){
        f.x+=f.u*dt;f.y+=f.v*dt;
        if(f.kind==='chip')f.v+=290*dt;
      }
    }
    if(typeof watchWetEffects==='function')watchWetEffects(dt);
    if(run.dirty&&!gameOver){run.dirty=false;saveNow('watch');}
  }


  function watchStandDown(){
    if(!watch)return;
    watchClearRun();
    watch.foes=[];watch.fall=55;watch.second=watch.warn=0;watch.nest=14;
  }

  // An opt-in, disposable practice mine. It never reads or writes the real slots.
  function watchPreparePractice(){
    if(!watchPractice||!SAVE_DISABLED)return;
    var c=Math.floor((player.x+PLAYER_W/2)/TILE);
    function dig(r,col){
      if(!world[r][col])return;
      terrainClearedKinds[r+':'+col]=world[r][col].type;
      world[r][col]=null;
    }
    for(var r=SKY_ROWS;r<SKY_ROWS+6;r++)dig(r,c);
    for(r=SKY_ROWS+3;r<SKY_ROWS+6;r++)
      for(var x=c-7;x<=c+7;x++)dig(r,x);
    player.y=player.renderY=(SKY_ROWS+6)*TILE-PLAYER_H;
    player.x=player.renderX=(c+.5)*TILE-PLAYER_W/2;
    watchPreparePool(c,dig);
    // A world-seed cave can split the practice floor. Keep the first
    // drill demonstration within reach, even over a deep random crevice.
    if(!watchPool){
      for(var dx=0;dx<=5;dx++){
        if(!world[SKY_ROWS+6][c+dx])world[SKY_ROWS+6][c+dx]=DIRT_PROTO;
      }
    }
    cam.snap=true;lightingInit();
    upgrades.drillLevel=2;
    bombsSmall=8;bombsLarge=6;
    cargo=['copper','copper','iron','silver'];money=850;
    p3.oreSales=BATH_TRADE;
    watch.seen=true;watch.sky=true;watch.plates=14;watch.deep=170;
    watch.fall=19;watch.next=38;watch.nest=0;
    watch.roster=[{id:201,hue:161,seed:.32,r:25},{id:202,hue:290,seed:.78,r:24},{id:203,hue:41,seed:.54,r:27}];
    skySlimeSerial=Math.max(204,skySlimeSerial);
  }
  function watchStartPractice(){
    if(!SAVE_DISABLED||!watchPractice)return;
    if(watchStartPool())return;
    // Keep the first burrow clear of the touch pad and the zoomed edges.
    for(var offset=isMobile?3:5;offset>=2;offset--)
      if(watchBurrow(player.x+PLAYER_W/2+offset*TILE,player.y+PLAYER_H-TILE/2))break;
    watchNote(isMobile?'Practice mine   ·   Hold Drill to fight. Tap Defenses to build.':'Practice mine   ·   Hold E to fight. Press K to build.',6);
  }
