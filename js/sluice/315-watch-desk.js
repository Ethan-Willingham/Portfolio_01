  // Field defenses. Only the first roach brings these controls onto the dash.
  function watchControls(){
    return '<div id="hc-patrol" hidden><button data-hc="defense" aria-keyshortcuts="k">'+p3Icon('guard')+
      '<span>Defenses</span><b id="hc-plates"></b><kbd>K</kbd></button>'+
      '<button id="hc-strike" hidden>'+p3Icon('mark')+' Drill <kbd>E</kbd></button></div>'+
      '<div id="hc-alert" role="status" hidden></div>';
  }
  function watchBind(){
    var b=p3El.strike;
    function release(){if(watchRun)watchRun.held=false;}
    b.addEventListener('pointerdown',function(e){
      if(!watchRun||p3Pane||gamePaused)return;
      e.preventDefault();b.setPointerCapture(e.pointerId);
      watchRun.held=true;watchRun.press=.32;
    });
    ['pointerup','pointercancel','lostpointercapture'].forEach(function(k){b.addEventListener(k,release);});
    window.addEventListener('blur',release);
    window.addEventListener('resize',function(){if(watchPlan)requestAnimationFrame(watchGuide);});
  }
  function watchHud(){
    var r=watchRun,a=p3El,w=watch;
    a.patrol.hidden=!(w&&w.seen&&!lunarActive);
    if(a.patrol.hidden){a.alert.hidden=true;return;}
    p3Text(a.plates,w.plates);
    p3Text(a.plates.nextElementSibling,gpConnected?'R3':'K');
    p3Text(a.strike.lastElementChild,gpConnected?'Y':'E');
    a.strike.hidden=!r.close||r.near>285;
    if(a.strike.hidden)r.held=false;
    var text=r.noticeT>0?r.notice:'';
    var danger=text&&r.noticeTone==='danger';
    if(r.close&&!r.close.spawn&&!text){
      var e=r.close,dx=e.x-player.x-PLAYER_W/2,dy=e.y-player.y-PLAYER_H/2;
      var arrow=['→','↘','↓','↙','←','↖','↑','↗'][(8+Math.round(Math.atan2(dy,dx)*4/Math.PI))%8];
      text='Roach  '+arrow+'  '+Math.ceil(r.near/TILE)+' m';
      if(w.foes.length>1)text+='   +'+(w.foes.length-1);
      danger=r.near<100;
    }
    // Give the rig radio (notably a live fuse warning) an unobstructed row.
    var radio=radioMsg.panelA>0&&(radioMsg.cur||radioMsg.show);
    a.alert.hidden=!text||(!!radio&&viewH<490);
    a.alert.style.top=radio&&text&&viewH>=490?(radioMsg.y+radioMsgLayout(radio.text).h+8)+'px':'';
    if(text){p3Text(a.alert,text);a.alert.classList.toggle('danger',!!danger);}
  }

  var guardPlans=[
    [62,3,'iron',2,'Trip coil','Fires a bolt every second when an enemy comes within 4 m of the rig.'],
    [155,6,'silver',3,'Forked coil','Strikes harder at 5 m and arcs to a second target within 3 m of the first.'],
    [300,11,'gold',4,'Storm coil','Strikes every 0.6 seconds out to 6 m. The first hit slows its target.']
  ];
  function watchRecipe(kind){
    var part=kind==='coil'?[0,2,'copper',2,'Coil tower','A long shot down a straight tunnel. Hits one target up to 7 m away.']:
      kind==='bell'?[0,4,'iron',2,'Bell tower','A heavy pulse knocks back and slows every intruder within 3.75 m.']:
      guardPlans[Math.min(2,watch.guard)];
    var idx=cargo.findIndex(function(u){return !cargoShiny(u)&&cargoType(u)===part[2];});
    var cost=part[1]+(idx<0?part[3]:0);
    return {depth:part[0],cost:cost,idx:idx,ore:part[2],extra:part[3],title:part[4],desc:part[5],
      label:cost+' plates'+(idx<0?'':' + 1 '+part[2])};
  }
  function watchPay(recipe){
    watch.plates-=recipe.cost;
    if(recipe.idx>=0)cargo.splice(recipe.idx,1);
  }
  function watchButton(id,title,disabled,style){
    return '<button data-hc="watch-'+id+'" class="'+(style||'')+'"'+(disabled?' disabled':'')+'>'+title+'</button>';
  }
  function watchIssue(kind,c,pilot){
    if(kind==='rig'){
      if(watch.guard>=3)return 'Fully fitted';
      if(watch.deep<c.depth)return 'Reach '+c.depth+' m to fit this coil';
    }else{
      if(watch.towers.length>=WATCH_LIMIT)return 'Move a tower from On duty';
      if(!bathsOpenForTrade())return ENABLE_BATH?'Sell '+storeBalance(BATH_TRADE)+' more in ore to reopen the baths':bathsClosedHint();
      if(!pilot)return 'Bathe a guest or take one off duty';
    }
    var n=c.cost-watch.plates;
    return n>0?'Find '+n+' more plate'+(n===1?'':'s'):'';
  }
  function watchDesk(focus){
    var d=p3El.desk,kind=watchTab,w=watch,rig=kind==='rig',posts=kind==='posts';
    var crew=watchCrewList();
    watchPick=crew.length?(watchPick+crew.length)%crew.length:0;
    var pilot=crew[watchPick],part=watchRecipe(kind),issue=watchIssue(kind,part,pilot);
    var html='<section class="hc-window defense" role="dialog" aria-modal="true" aria-label="Defenses">'+
      '<header>'+p3Icon('guard')+'<h2>Defenses</h2><span>'+w.plates+' plates</span>'+p3Btn('close','','close','','Close [Esc]')+'</header>'+
      '<div class="wd-tabs">'+['rig','coil','bell','posts'].map(function(k,i){
        return '<button data-hc="watch-tab-'+k+'" aria-pressed="'+(k===kind)+'">'+
          ['Rig coil','Coil tower','Bell tower','On duty · '+w.towers.length][i]+'</button>';
      }).join('')+'</div>';
    if(!posts){
      var fitted=rig&&w.guard===3;
      html+='<div class="wd-body"><div class="wd-print"><canvas width="360" height="370"></canvas></div>'+
        '<div class="wd-info"><small>'+(rig?'Rig defense   /   '+w.guard+' of 3 fitted':'Tower   /   '+w.towers.length+' of '+WATCH_LIMIT+' placed')+'</small>'+
        '<h3>'+part.title+'</h3><p>'+part.desc+' Rock blocks fire.</p>';
      if(!rig&&pilot)html+='<div class="wd-pilot"><small>Pilot</small><b style="--hue:'+pilot.hue+'">'+p3Name(pilot.id)+'</b>'+
        (crew.length>1?watchButton('next','Switch '+p3Icon('arrow')):'')+'</div>';
      if(!fitted)html+='<div class="wd-cost">'+part.label+'<span>'+(part.idx<0?'Carry 1 '+part.ore+' to save '+part.extra+' plates':'Uses ore from cargo')+'</span></div>';
      html+=watchButton('craft',issue||(rig?'Fit to rig':'Choose location  →'),!!issue,'wd-gold')+'</div></div>';
    }else{
      html+='<div class="wd-posts">'+(w.towers.length?w.towers.map(function(t,i){
        var meter=Math.round((t.x-player.x-PLAYER_W/2)/TILE),depth=Math.floor(t.y/TILE)-SKY_ROWS+1;
        return '<div><b>'+(t.kind==='coil'?'Coil':'Bell')+' '+(i+1)+' · '+(t.crew?p3Name(t.crew.id):'Idle')+
          '<span>'+(depth?depth+' m deep':'Surface')+' · '+(meter===0?'Here':Math.abs(meter)+' m '+(meter<0?'west':'east'))+' · '+t.down+' stopped</span></b>'+
          watchButton('move-'+t.id,'Move')+watchButton('duty-'+t.id,t.crew?'Rest':pilot?'Send '+p3Name(pilot.id):'No pilot',!t.crew&&!pilot)+'</div>';
      }).join(''):'<p>Build a tower with plates from intruders and a guest who’s had a bath. Move it here for free as you dig deeper.</p>')+'</div>';
    }
    html+='<footer><div>'+(watchPractice?'Practice · no saves':w.kills+' defeated · '+w.defended+' by towers')+'</div>'+
      (watchPractice?watchButton('roach','Lure roach')+watchButton('pair','Call sky pair'):
       '<span>'+(isMobile?'Hold Drill':gpConnected?'Hold Y':'Hold E')+' to strike'+(isMobile?' · Items for bombs':gpConnected?' · X or LB for bombs':' · 1 or 2 for bombs')+'</span>')+'</footer></section>';
    d.innerHTML=html;
    if(!posts){
      var g=d.querySelector('canvas').getContext('2d');
      g.translate(180,192);g.scale(6,6);
      if(!rig){
        g.translate(0,6);watchTower(g,{kind:kind,crew:pilot},1.2,false);
      }else{
        g.scale(1.85,1.85);g.translate(-5,3);
        watchBox(g,-6,4,14,3,'#cc7242','#171919');
        watchBox(g,-4,2,10,2,'#607880','#182833');
        watchCoil(g,-.44,0,'#90ffeb');
        for(var i=0;i<3;i++)watchDisk(g,-2+i*3.2,5.5,.75,i<w.guard?'#abffcf':'#412d2a');
      }
    }
    (d.querySelector('[data-hc="watch-'+focus+'"]:enabled')||d.querySelector('[aria-pressed=true]')).focus({preventScroll:true});
  }
  function watchAction(key){
    if(!watch||!watch.seen||bathMode||lunarActive)return;
    if(key==='defense'){p3Open('defense');return;}
    if(p3Pane!=='defense')return;
    var act=key.slice(6),w=watch,kind=watchTab;
    if(watchPlan){
      if(act==='back')p3Open('defense');
      if(act==='place')watchPlace();
      return;
    }
    if(act==='pair'||act==='roach'){
      if(!watchPractice||!SAVE_DISABLED)return;
      p3Close();
      if(act==='pair'){w.second=0;watchWarn();}
      else{
        var point=watchCrawlPoint(3,6);
        if(!point||!watchBurrow(point.x,point.y))watchNote('Move closer to a tunnel wall to lure a roach.',3);
      }
      return;
    }
    if(act.indexOf('tab-')===0){watchTab=act.slice(4);watchDesk();return;}
    if(act==='next'){watchPick++;watchDesk('next');return;}
    var crew=watchCrewList(),pilot=crew[watchPick];
    if(act==='craft'){
      var part=watchRecipe(kind);
      if(watchIssue(kind,part,pilot))return;
      if(kind!=='rig'){watchChoose(kind,pilot);return;}
      watchPay(part);w.guard++;
      saveNow('guard');p3Close(true);sfxPlay('ui-confirm');
      watchNote(part.title+' fitted   ·   Fires automatically at close range',3);
      return;
    }
    var tower=w.towers.find(function(t){return t.id===Number(act.split('-')[1]);});
    if(!tower)return;
    if(act.indexOf('move-')===0){watchChoose(tower.kind,tower.crew,tower);return;}
    if(act.indexOf('duty-')===0){
      if(tower.crew?watchCrewRelease(tower):pilot&&watchCrewAssign(tower,pilot.id)){
        sfxPlay('ui-click');saveNow('crew');watchDesk(act);
      }
    }
  }

  // Work in the paused world, with a tile-for-tile indication of lines of fire.
  function watchChoose(kind,pilot,tower){
    var col=Math.floor((player.x+PLAYER_W/2)/TILE);
    var row=Math.max(SKY_ROWS-1,Math.floor((player.y+PLAYER_H/2)/TILE));
    var d=p3El.desk;
    watchPlan={kind:kind,crew:pilot,tower:tower,c:col,r:row};
    d.classList.add('placing');
    d.innerHTML='<canvas id="wd-map" aria-label="Choose an open spot"></canvas>'+
      '<div class="wd-strip">'+watchButton('back','Back')+'<span aria-live="polite"></span>'+
      watchButton('place',tower?'Move here':'Build here',false,'wd-gold')+'</div>';
    var map=d.querySelector('canvas');
    function pick(e){
      if(!watchPlan)return;
      var box=map.getBoundingClientRect();
      watchPlan.c=Math.floor((cam.x+(e.clientX-box.left)*viewW/box.width/worldScale)/TILE);
      watchPlan.r=Math.max(SKY_ROWS-1,Math.floor((cam.y+(e.clientY-box.top)*viewH/box.height/worldScale)/TILE));
      watchGuide();
    }
    map.addEventListener('pointerdown',function(e){map.setPointerCapture(e.pointerId);pick(e);});
    map.addEventListener('pointermove',function(e){if(e.buttons)pick(e);});
    for(var offset of [2,-2,1,-1,0]){
      watchPlan.c=col+offset;
      if(!watchBlocked(watchPlan))break;
    }
    watchGuide();
  }
  function watchBlocked(p){
    var x=(p.c+.5)*TILE,y=(p.r+.5)*TILE;
    if(p.c<0||p.c>=COLS||p.r<SKY_ROWS-1||p.r>=TOTAL_ROWS||!watchInView(x,y,0))return 'Pick a visible spot';
    if(tileAt(p.r,p.c))return 'Solid rock';
    if(p.r>=SKY_ROWS&&!lightArr[p.r*lightCols+p.c])return 'Explore here first';
    if(watch.towers.some(function(t){return t!==p.tower&&t.x===x&&t.y===y;}))return 'Already occupied';
    return '';
  }
  function watchPlanKey(k,repeat){
    var p=watchPlan;
    if(k==='escape'){if(!repeat)p3Open('defense');return true;}
    if(k==='enter'){if(!repeat)watchPlace();return true;}
    var delta={arrowleft:[-1,0],arrowright:[1,0],arrowup:[0,-1],arrowdown:[0,1]}[k];
    if(!delta)return false;
    var c=p.c+delta[0],r=p.r+delta[1];
    if(r>=SKY_ROWS-1&&watchInView((c+.5)*TILE,(r+.5)*TILE,0)){p.c=c;p.r=r;}
    watchGuide();
    return true;
  }
  function watchGuide(){
    if(!watchPlan)return;
    var p=watchPlan,d=p3El.desk,map=d.querySelector('#wd-map');
    var issue=watchBlocked(p),ok=!issue,range=watchRange(p);
    var x=(p.c+.5)*TILE,y=(p.r+.5)*TILE;
    var size=Math.min(2,window.devicePixelRatio||1);
    if(map.width!==Math.round(viewW*size))map.width=Math.round(viewW*size);
    if(map.height!==Math.round(viewH*size))map.height=Math.round(viewH*size);
    var g=map.getContext('2d');
    g.save();g.clearRect(0,0,map.width,map.height);
    g.fillStyle='#04111b55';g.fillRect(0,0,map.width,map.height);
    var scale=worldScale*size;
    g.setTransform(scale,0,0,scale,(x-cam.x)*scale,(y-cam.y)*scale);
    var color=ok?'#a6ffe2':'#ff8967';
    g.lineWidth=1/worldScale;g.strokeStyle=color;
    if(ok){
      g.fillStyle='#52f0cb30';
      for(var a=-7;a<=7;a++)for(var b=-7;b<=7;b++){
        var dx=TILE*a,dy=TILE*b;
        if(Math.hypot(dx,dy)<=range&&watchClear(x,y,x+dx,y+dy))
          g.fillRect(dx-15.5,dy-15.5,31,31);
      }
      g.setLineDash([3,4]);g.beginPath();g.arc(0,0,range,0,Math.PI*2);g.stroke();g.setLineDash([]);
    }
    g.lineWidth=1.6;g.strokeRect(-16,-16,32,32);
    if(ok)watchTower(g,p,1.2,!!tileAt(p.r-1,p.c));
    else{watchStroke(g,-9,-9,9,9,color,2);watchStroke(g,9,-9,-9,9,color,2);}
    g.restore();
    d.querySelector('[data-hc="watch-place"]').disabled=!ok;
    d.querySelector('.wd-strip span').textContent=issue||
      (isMobile?'Tap open ground':gpConnected?'D-pad to aim · A to place':'Click or use arrows · Enter to place')+
      (p.tower?' · Free':' · '+watchRecipe(p.kind).label);
  }
  function watchPlace(){
    var p=watchPlan;
    if(!p||watchBlocked(p))return;
    var w=watch,post=p.tower;
    if(!post){
      var part=watchRecipe(p.kind);
      if(watchIssue(p.kind,part,p.crew))return;
      post={kind:p.kind,id:w.serial,crew:null,down:0,cd:0};
      if(!watchCrewAssign(post,p.crew.id))return;
      watchPay(part);w.serial++;w.deployed++;w.towers.push(post);
    }
    post.x=(p.c+.5)*TILE;post.y=(p.r+.5)*TILE;
    var name=post.crew?p3Name(post.crew.id)+' on duty':'Empty tower moved';
    watchPick=0;p3Close(true);saveNow('tower');
    sfxPlay('metal-latch',{gain:.59,rate:.81,pan:sfxPanAt(post.x)});
    watchNote(name,2.6);
  }
