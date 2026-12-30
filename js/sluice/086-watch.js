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
    watchRun.preview=watchPractice;
  }
  // Save the journey, not cached routes, hit particles or transient input.
  function watchSave(){
    if(!watch||(!watch.seen&&!watch.roster.length))return null;
    var clean=Object.assign({},watch,{foes:[],towers:[]});
    watch.foes.forEach(function(e){
      if(e.hp>0)clean.foes.push({kind:e.kind,id:e.id,x:e.x,y:e.y,vx:e.vx,vy:e.vy,dir:e.dir,
        hp:e.hp,maxHp:e.maxHp,sky:e.sky,nymph:e.nymph,spawn:e.spawn,age:e.age});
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
      var e=watchSpawn(a.kind,a.x,a.y,!!a.sky,a.dir);
      if(!e)return;
      if(Number.isSafeInteger(a.id)&&a.id>0)e.id=a.id;
      if(e.kind==='roach'&&typeof a.nymph==='boolean')e.nymph=a.nymph;
      serial=Math.max(serial,e.id+1);
      e.maxHp=Math.min(90,a.maxHp>>>0||e.maxHp);
      e.hp=Math.min(e.maxHp,a.hp);e.age=Number.isFinite(a.age)?a.age:0;
      e.spawn=Math.min(.9,Math.max(0,a.spawn||0));e.recover=.8;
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
  function watchSpawn(kind,x,y,sky,dir){
    if(watch.foes.length>=10||!Number.isFinite(x+y))return null;
    var hp=kind==='roach'?2+Math.min(9,Math.floor(watch.deep/120)):
      kind==='brute'?10+Math.floor(watch.deep/80):4+Math.floor(watch.deep/130);
    // Size belongs to the hatch site. Crossing the seam during a chase
    // or loading the mine again must not change the crawler mid-stride.
    var nymph=kind==='roach'&&y<(SKY_ROWS+80)*TILE;
    var e={id:watch.serial++,kind:kind,nymph:nymph,x:x,y:y,vx:sky?dir*34:0,vy:sky?130:0,dir:dir<0?-1:1,
      angle:sky?1.57:dir<0?Math.PI:0,stride:0,sky:sky,spawn:sky?0:.9,wind:0,hit:0,
      stun:0,slow:0,age:0,recover:0,hp:hp,maxHp:hp};
    watch.foes.push(e);
    return e;
  }
  function watchHit(e,dmg,x,y,source,tower){
    if(!e||e.hp<=0)return;
    e.hp=Math.max(0,e.hp-dmg);e.hit=.14;e.wound=1.3;
    var color=e.nymph?'#79513d':e.kind==='roach'?'#ee9945':e.kind==='brute'?'#b793e6':'#ff6043';
    watchBurst(e.x,e.y,color,e.hp?4:12);
    var local=Math.abs(e.x-player.x)<450&&Math.abs(e.y-player.y)<340;
    if(local)sfxPlay(e.hp?'enemy-hit':'obstacle-hit',{gain:e.hp?.36:.56,pan:sfxPanAt(e.x)});
    if(e.hp){
      if(source==='drill'||source==='bell'||source==='blast'){
        e.stun=source==='bell'?.36:.13;e.wind=0;
        watchPush(e,e.x-x,e.y-y,source==='blast'?27:13);
      }
      return;
    }
    var amount=e.kind==='brute'?3:e.kind==='skitter'?2:1;
    watch.plates+=amount;watch.kills++;
    if(tower){tower.down++;watch.defended++;}
    if(local){
      watchFX('loot',e.x,e.y-12,0,-19,'#ffdfa5',1.32,'+'+amount+(amount===1?' plate':' plates'));
      sfxPlay('ring-collect',{gain:.35,pan:sfxPanAt(e.x)});
    }
    if(watch.kills===1&&!watch.warn)watchNote('First plate recovered. Open Defenses to see what it makes.',4.5);
    else if(!local&&tower&&watchRun.noticeT<=0)watchNote(p3Name(tower.crew.id)+' stopped an intruder   ·   +'+amount+(amount===1?' plate':' plates'),2.8);
    watchRun.dirty=true;
  }
  function watchPush(e,dx,dy,amount){
    var d=Math.hypot(dx,dy)||1;
    for(var j=0;j<amount;j+=3){
      var step=Math.min(3,amount-j)/d;
      watchSlide(e,dx*step,dy*step,watchFoeRadius(e));
    }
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
    sfxPlay('discovery',{gain:.78});
  }
  function watchArrival(side,brute){
    var shaft=watchShaftX();
    if(shaft==null)return false;
    var start=shaft+side*TILE*(8+Math.random()*3);
    start=Math.max(TILE*1.5,Math.min((COLS-1.5)*TILE,start));
    var heavy=brute||watch.deep>=210&&Math.random()<Math.min(.44,watch.deep/1200);
    return !!watchSpawn(heavy?'brute':'skitter',start,SKY_ROWS*TILE-388,true,-side);
  }
  function watchSchedule(dt,depth){
    var w=watch;
    if(depth>=WATCH_FIRST&&w.nest<=0&&(depth>=w.next||w.next===0)){
      var point=watchCrawlPoint(4,7);
      if(point&&watchSpawn('roach',point.x,point.y,false,point.x<player.x?1:-1)){
        w.next=depth+14+Math.floor(Math.random()*9);
        w.nest=10;
        if(!w.seen){
          w.seen=true;
          watchNote(isMobile?'A tunnel roach! Hold Drill as it closes in.':'A tunnel roach! Hold E to turn the cutter on it.',4.3,'danger');
          sfxPlay('discovery',{gain:.6});watchRun.dirty=true;
        }
      }
    }
    if(!w.seen)return;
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
        if(watchArrival(w.side,watchRun.callBrute)){
          watchRun.callBrute=false;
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
    if(e.sky||e.stun>0)return;
    if(e.wind>0){
      e.wind=Math.max(0,e.wind-dt);
      if(!e.wind){
        e.recover=1.65;
        if(d<(e.nymph?24:33)&&watchRun.grace<=0&&!roverMode&&watchClear(e.x,e.y,x,y)){
          var loss=(e.kind==='brute'?24:e.kind==='skitter'?12:6)+Math.floor(watch.deep/95);
          player.hull=Math.max(0,player.hull-loss);watchRun.grace=.94;
          damageFlashT=Math.max(damageFlashT,.29);sfxPlay('hull-hit',{gain:.7,pan:sfxPanAt(x)});
          watchFX('loot',x,y-13,0,-25,'#ff906f',.86,'−'+loss+' hull');
          if(!player.hull)endGame({type:'swarm',foe:e.kind});
        }
        watchPush(e,-dx,-dy,16);
      }
      return;
    }
    if(e.recover<=0&&d<=(e.nymph?20:27)&&watchClear(e.x,e.y,x,y)){
      e.wind=e.kind==='brute'?.55:e.kind==='skitter'?.37:.55;
      e.angle=Math.atan2(dy,dx);
      sfxPlay('drill-bounce',{rate:1.47,gain:.28,pan:sfxPanAt(e.x)});
    }
  }
  function watchApproach(dt,x,y){
    var list=watch.foes,deep=watch.deep;
    for(var i=0;i<list.length;i++){
      var e=list[i];e.age+=dt;
      e.slow=Math.max(0,e.slow-dt);e.hit=Math.max(0,e.hit-dt);e.wound=Math.max(0,(e.wound||0)-dt);e.recover=Math.max(0,e.recover-dt);
      e.stun=Math.max(0,e.stun-dt);
      if(e.hp<=0)continue;
      if(e.spawn>0){e.spawn=Math.max(0,e.spawn-dt);continue;}
      if(e.stun>0||e.wind>0)continue;
      var speed=e.nymph?23:(e.kind==='roach'?49:e.kind==='brute'?61:86)+Math.min(54,deep*.061);
      if(Math.hypot(e.x-x,e.y-y)>(e.nymph?15:18)||e.sky){
        var queue=false;
        for(var j=0;j<i;j++){
          var other=list[j];
          if(other.hp>0&&Math.abs(e.x-other.x)<17&&Math.abs(e.y-other.y)<17&&
             Math.hypot(other.x-x,other.y-y)<Math.hypot(e.x-x,e.y-y)){queue=true;break;}
        }
        if(!queue||e.sky)watchMoveFoe(e,dt,speed*(e.slow>0?.31:1));
      }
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
          sfxPlay('stinger-hit',{gain:.38,rate:1.35});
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
      if(Math.abs(x-t.x)<390&&Math.abs(y-t.y)<270)
        sfxPlay(coil?'stinger-hit':'ring-collect',{rate:coil?1:.59,gain:.45,pan:sfxPanAt(t.x)});
    }
  }
  function watchIntent(){
    return watchRun&&(watchRun.press>0||watchRun.held||keys.e||keys.E);
  }
  function watchCutter(dt,x,y){
    var run=watchRun;
    run.cut=Math.max(0,run.cut-dt);run.arm=Math.max(0,run.arm-dt);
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
        run.target=e;run.reach=Math.min(33,Math.max(12,Math.hypot(dx,dy)-6));
        run.aim=Math.atan2(dy,dx-(player.dir<0?-6:6));
        run.impact=.076;
        sfxPlay('drill-bounce',{gain:.55,rate:1.28});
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
    a.withdraw=0;spinDrill(34+upgrades.drillLevel*3,dt);
    return true;
  }
  function watchTick(dt){
    if(!watch||!player||!(dt>0)||lunarActive||bathMode||bathFading||gamePaused||gameOver||gameWon||p3Pane||
      shopState!=='closed'||sluiceStationOpen||cargoManifestOpen||ledgerOpen||softPlayEnabled||bathPreview||ENABLE_COMBAT)return;
    var run=watchRun,w=watch;
    if(run.preview)watchStartPractice();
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
      if(f.kind==='chip'||f.kind==='loot'){
        f.x+=f.u*dt;f.y+=f.v*dt;
        if(f.kind==='chip')f.v+=290*dt;
      }
    }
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
    cam.snap=true;lightingInit();
    upgrades.drillLevel=2;
    bombsSmall=8;bombsLarge=6;
    cargo=['copper','copper','iron','silver'];money=850;
    p3.oreSales=520;
    watch.seen=true;watch.sky=true;watch.plates=14;watch.deep=170;
    watch.fall=19;watch.next=38;watch.nest=0;
    watch.roster=[{id:201,hue:161,seed:.32,r:25},{id:202,hue:290,seed:.78,r:24},{id:203,hue:41,seed:.54,r:27}];
    skySlimeSerial=Math.max(204,skySlimeSerial);
  }
  function watchStartPractice(){
    watchRun.preview=false;
    if(!SAVE_DISABLED||!watchPractice)return;
    watchSpawn('roach',player.x+PLAYER_W/2+6*TILE,player.y+PLAYER_H-11*WATCH_NYMPH_SCALE,false,-1);
    watchNote(isMobile?'Practice mine   ·   Hold Drill to fight. Tap Defenses to build.':'Practice mine   ·   Hold E to fight. Press K to build.',6);
  }
