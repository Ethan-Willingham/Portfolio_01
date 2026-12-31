  // The journal reads the live grid. The map only inks a connected cut in an
  // explored patch, so a deep cavity can't give itself away through a wall.
  function valleyLocation(){
    return {x:Math.floor((player.x+PLAYER_W*.5)/TILE),d:Math.floor((player.y+PLAYER_H+.1)/TILE)-SKY_ROWS};
  }
  function valleyRoutes(){
    if(!valley)return [];
    var a=valley.sites.filter(function(s){return valley.found[s.key]}).slice();
    if(valley.anchor)a.unshift({key:'anchor',label:'Amber root',color:'#fab364',x:valley.anchor.x,d:valley.anchor.d});
    if(valley.line&&!valleyFloor(valley.line))valley.line=valleyNextLanding(valley.line);
    if(valley.line)a.unshift({key:'line',label:'Last winch',color:'#ffe19a',x:valley.line.x,d:valley.line.d});
    return a;
  }
  function valleyFloor(s){
    // Search along this ledge after digging. Never deliver into rock, into
    // a different sealed cavern, or into a shaft the player has opened up.
    for(var off=0;off<12;off++)for(var k=0;k<2;k++){
      var c=s.x+(k?off:-off),r=SKY_ROWS+s.d;
      if(c<0||c>=COLS||r<SKY_ROWS||r>=TOTAL_ROWS)continue;
      if(!lightArr[(r-1)*COLS+c]||!tileAt(r,c))continue;
      var x=(c+.5)*TILE-PLAYER_W/2,y=r*TILE-PLAYER_H;
      if(!solidAt(x,y,PLAYER_W,PLAYER_H))return {x:x,y:y};
    }
    return null;
  }
  function valleyNextLanding(old){
    // Walk down the original, lit shaft. Never skip an intact wall or
    // deliver the rig into an isolated pocket underneath it.
    if(!old)return null;
    for(var d=old.d;d<=1200;d++){
      var r=SKY_ROWS+d;
      if(!lightArr[(r-1)*COLS+old.x])break;
      if(tileAt(r,old.x)){
        var ledge={x:old.x,d:d};
        return valleyFloor(ledge)?ledge:null;
      }
    }
    return null;
  }
  function valleyRide(op){
    if(p3Pane!=='valley'||!valley)return;
    var here=valleyLocation();
    if(op==='plant'){
      if(!valley.found.root||!player.onGround||here.d<2||here.d>1200||!valleyFloor(here))return;
      valley.anchor=here;valley.noteTime=0;saveNow('valley-anchor');sfxPlay('metal-latch',{gain:.56,rate:.78});
      p3Open('valley');valleyMapAction('notes');return;
    }
    var s=valleyRoutes().find(function(a){return a.key===op});
    if(!s||!p3Town()||!p3.recall||here.d>0||!player.onGround)return;
    var pos=valleyFloor(s);if(!pos)return;
    if(s.key!=='anchor'&&s.key!=='line'&&!s.free&&!valley.rigged[s.key]){
      if(!p3.shells)return;
      p3.shells--;valley.rigged[s.key]=true;
    }
    p3Close(true);surfaceSlimeGrabEnd(undefined,true);siphonStop();
    drilling=null;player.drillGlideLockX=player.drillGlideLockY=null;
    player.drillGlideT=0;player.thrustSpool=0;player.vx=player.vy=0;
    player.renderX=player.x=pos.x;player.renderY=player.y=pos.y;
    valley.noteTime=0;p3.hold=0;cam.snap=true;resetFlightBank();resetLandingFeedback();
    for(var j=0;j<18;j++)p3Burst(player.x+11,player.y+14,s.color);
    sfxPlay('teleport',{gain:.73,rate:.91});showMsg(s.label+'    ·    U to winch home');
    saveNow('valley-line');
  }
  function valleyBook(){
    if(!valley)return '<div class="hc-front">No chart for this region.</div>';
    var v=valley,here=valleyLocation(),ashore=p3Town()&&player.onGround&&here.d<=0;
    var trail=valleyRoutes();
    var text='<article id="valley-notes" hidden>';
    if(trail.length){
      text+='<small>Return lines &nbsp; · &nbsp; '+p3.shells+(p3.shells===1?' shell':' shells')+'</small><p>'+(p3.recall?(ashore?'U from a ledge leaves a free line. Spend a shell to keep a discovery linked.':'Stand in town to ride a line from the surface.'):'Fit the rescue winch in town to use these routes.')+'</p>';
      trail.forEach(function(s){
        var ready=s.free||v.rigged[s.key]||s.key==='anchor'||s.key==='line',ok=valleyFloor(s);
        var label=(!ok?'Ledge lost':ready?'Ride':'1 shell');
        text+='<button class="vl-link" data-hc="route-'+s.key+'" '+(!p3.recall||!ashore||!ok||(!ready&&!p3.shells)?'disabled':'')+'><span>'+s.label+'<small>'+s.d+' m</small></span><b>'+label+'</b></button>';
      });
    }
    if(v.found.root){
      text+='<h4>Amber root</h4><p>Keep one ledge for the trip back. Move it whenever you find a better spot.</p>'+
        '<button class="vl-link" data-hc="route-plant" '+(!player.onGround||here.d<2||!valleyFloor(here)?'disabled':'')+'>'+(v.anchor?'Move root here':'Root here')+p3Icon('down')+'</button>';
    }
    if(v.found.echo)text+='<h4>Echo</h4><p>Land underground. A blue ripple marks nearby sealed air.</p>';
    if(v.found.sight)text+='<h4>Second sight</h4><p>Your lamp looks for buried ore when the rig rests.</p>';
    var notes=v.sites.filter(function(s){if(s.deep)return !v.found[s.key]&&depthRecord>=s.deep;return !v.found[s.key]&&(s.key==='bloom'?v.found.shell:s.key!=='shell'||depthRecord>=275||seamComplete)});
    if(notes.length){
      text+='<small>Word around town</small>';
      notes.forEach(function(s){
        text+='<h4>'+(s.deep?s.label:s.key==='shell'?'The old floor':s.key==='bloom'?'Below the grove':s.key==='choir'?'West · 226 m':'East · 231 m')+'</h4><p>'+s.hint+'</p>';
      });
    }
    if(v.found.mend)text+='<h4>Shell Beds</h4><p>Rest against a soft slime to repair your hull underground.</p>';
    if(v.found.turbine)text+='<h4>Water drive</h4><p>Immerse the cab and release the drill to recharge.</p>';
    if(v.found.crossed)text+='<h4>Starfall</h4><p>Hard landings no longer damage the rig. The gap under the two ledges leads home.</p>';
    if(!trail.length)text+='<h4>Reading the chart</h4><p>Your tunnels are gold. Mint marks open caves. Find a landing in a distant cavern to open a return line.</p>';
    if(hollowsNext())text+='<h4>Mineral trail</h4><p>'+hollowsNext().rumor+'</p>';
    return text+'<div class="vl-links">'+p3Btn('book','Journal','map','J')+
      (atStoreCounter()?p3Btn('rig','Store','gear','G'):'')+'</div></article>';
  }

  /* ---- Full valley chart. The field desk owns pause, focus and dismissal. ---- */
  var valleyMap=null;
  function valleyMapRelease(){
    if(!valleyMap)return;
    valleyMap.size.disconnect();
    valleyMap=null;
  }
  function valleyPosition(c,d){
    var dx=Math.floor(c)-DECK_CENTER_COL,depth=Math.floor(d);
    return (dx?Math.abs(dx)+' m '+(dx<0?'west':'east'):'Town')+'  ·  '+
      (depth<0?-depth+' m up':depth?depth+' m deep':'Surface');
  }
  function valleyPlot(title,notes){
    var here=valleyLocation(),desk=p3El.desk;
    desk.innerHTML='<div class="hc-window valley" role="dialog" aria-modal="true" aria-label="'+title+'">'+
      '<header><h2>'+title+'</h2><div class="vl-pos">'+valleyPosition(here.x,here.d)+'</div>'+
      p3Btn('map-rig','My rig','locate','','Center on my rig (Home)')+
      p3Btn('map-fit','Whole valley','expand','','Show the whole valley (0)')+
      p3Btn('map-notes','Routes','line','','Return lines and field notes')+
      p3Btn('close','','close','','Close map (M or Esc)')+'</header>'+
      '<div class="vl-grid"><div class="vl-chart">'+
      '<canvas id="valley-paper" aria-label="Valley map. Use arrows to pan, plus and minus to zoom and Home to find your rig."></canvas>'+
      '<div class="vl-zoom">'+p3Btn('map-in','','plus','','Zoom in (+)')+p3Btn('map-out','','minus','','Zoom out (-)')+'</div>'+
      '<div class="vl-probe" hidden></div></div>'+notes+'</div>'+
      '<footer><div class="vl-key"><i></i>Rig<i></i>Tunnel<i></i>Cave<i></i>Lake<i></i>Discovery</div>'+
      '<span></span></footer></div>';
    // No held nozzle or movement should leak through from a second finger.
    siphonStop();
    var el=desk.querySelector('#valley-paper');
    var m=valleyMap={el:el,mode:'rig',w:0,h:0,scale:1,points:new Map(),routes:valleyRoutes(),
      hint:desk.querySelector('footer>span'),
      probe:desk.querySelector('.vl-probe'),notes:desk.querySelector('article'),toggle:desk.querySelector('#hc-map-notes')};
    m.toggle.setAttribute('aria-expanded','false');
    m.toggle.setAttribute('aria-controls',m.notes.id);
    function resize(){
      var w=el.clientWidth,h=el.clientHeight;
      if(valleyMap!==m||!w||!h||m.w===w&&m.h===h)return;
      m.points.clear();m.tap=null;el.classList.remove('panning');
      m.w=w;m.h=h;
      m.min=Math.max(.04,Math.min((w-32)/COLS,(h-72)/1200));
      m.near=Math.max(4,Math.min(21,w/96,h/46));
      if(m.mode==='rig'||m.mode==='fit')valleyMapAction(m.mode);
      else valleyMapMove(m,0,0,1);
    }
    m.size=new ResizeObserver(resize);
    m.size.observe(el);
    resize();
    valleyMapGestures(m);
    desk.querySelector('#hc-close').focus({preventScroll:true});
  }
  function valleyMapAction(op){
    var m=valleyMap;if(!m)return;
    if(op==='notes'){
      m.notes.hidden=!m.notes.hidden;
      m.toggle.setAttribute('aria-expanded',String(!m.notes.hidden));
      return;
    }
    if(op==='in'||op==='out'){
      valleyMapMove(m,0,0,op==='in'?1.5:1/1.5);
      return;
    }
    m.mode=op;
    m.scale=op==='fit'?m.min:Math.min(m.near,m.h/Math.max(1,-player.y/TILE+SKY_ROWS)/1.6);
    m.x=op==='fit'?COLS/2:(player.x+PLAYER_W/2)/TILE;
    m.y=op==='fit'?600:(player.y+PLAYER_H/2)/TILE-SKY_ROWS;
    valleyMapDraw(m);
  }
  function valleyMapKey(k){
    if(!valleyMap)return false;
    var op={'+':'in','=':'in','-':'out','_':'out','0':'fit',home:'rig'}[k];
    if(op)valleyMapAction(op);
    else{
      var x=k==='arrowleft'||k==='a'?1:k==='arrowright'||k==='d'?-1:0;
      var y=k==='arrowup'||k==='w'?1:k==='arrowdown'||k==='s'?-1:0;
      if(!x&&!y)return false;
      valleyMapMove(valleyMap,x*48,y*48,1);
    }
    return true;
  }
  // Pin the metre under the mouse or the pinch midpoint to the same
  // screen pixel, including when a pinch becomes a one-finger drag.
  function valleyMapMove(m,dx,dy,factor,px,py){
    var next=Math.max(m.min,Math.min(48,m.scale*factor));
    m.x+=(px==null?0:px-m.w/2)*(1/m.scale-1/next)-dx/next;
    m.y+=(py==null?0:py-m.h/2)*(1/m.scale-1/next)-dy/next;
    m.mode='free';m.scale=next;
    valleyMapDraw(m);
  }
  function valleyMapDraw(m){
    var z=m.scale,hw=m.w/(2*z),hh=m.h/(2*z);
    var altitude=Math.max(0,SKY_ROWS-player.y/TILE);
    var top=Math.max(50/z,Math.min(hh*.76,21),altitude?altitude+hh*.65:0);
    m.x=hw>=COLS/2?COLS/2:Math.min(COLS-hw,Math.max(hw,m.x));
    m.y=Math.max(hh-top,Math.min(1200+22/z-hh,m.y));
    m.probe.hidden=true;
    m.overview=z<1.5||z===m.min;
    m.el.classList.toggle('overview',m.overview);
    p3Text(m.hint,m.overview?(isMobile?'Tap':'Click')+' a spot to zoom in':'Drag to pan  ·  '+(isMobile?'Pinch':'Scroll')+' to zoom');
    valleyPaint(m,false);
  }
  function valleyMapGestures(m){
    var el=m.el,points=m.points;
    function sample(){
      var it=points.values(),p=it.next().value,q=it.next().value;
      if(!q)return {x:p.x,y:p.y,len:0};
      return {x:(p.x+q.x)/2,y:(p.y+q.y)/2,len:Math.max(1,Math.hypot(p.x-q.x,p.y-q.y))};
    }
    function point(e){
      var box=el.getBoundingClientRect();
      return {x:e.clientX-box.left,y:e.clientY-box.top};
    }
    function read(p){
      var x=m.x+(p.x-m.w/2)/m.scale,d=m.y+(p.y-m.h/2)/m.scale;
      if(x<0||x>=COLS||d>=1200){m.probe.hidden=true;return;}
      var name=valleyCellName(Math.floor(x),Math.floor(d));
      p3Text(m.probe,(name?name+'  ·  ':'')+valleyPosition(x,d));
      m.probe.hidden=false;
      var width=m.probe.offsetWidth,height=m.probe.offsetHeight;
      m.probe.style.left=Math.round(Math.min(m.w-width-5,Math.max(5,p.x-width/2)))+'px';
      m.probe.style.top=Math.round(p.y<height+20?p.y+18:p.y-height-14)+'px';
    }
    el.addEventListener('wheel',function(e){
      e.preventDefault();
      var p=point(e),delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?m.h:1);
      valleyMapMove(m,0,0,Math.exp(-Math.max(-1,Math.min(1,delta*.0025))),p.x,p.y);
    },{passive:false});
    el.addEventListener('pointerdown',function(e){
      if(e.button!==0||points.size>=2)return;
      el.setPointerCapture(e.pointerId);
      points.set(e.pointerId,point(e));
      m.tap=points.size===1?point(e):null;
      el.classList.add('panning');m.probe.hidden=true;
    });
    el.addEventListener('pointermove',function(e){
      var p=point(e);
      if(!points.has(e.pointerId)){
        if(!points.size&&e.pointerType==='mouse')read(p);
        return;
      }
      if(m.tap&&Math.hypot(p.x-m.tap.x,p.y-m.tap.y)<4)return;
      m.tap=null;
      var old=sample();
      points.set(e.pointerId,p);
      var now=sample();
      valleyMapMove(m,now.x-old.x,now.y-old.y,old.len?now.len/old.len:1,old.x,old.y);
    });
    function end(e){
      if(!points.delete(e.pointerId))return;
      if(!points.size)el.classList.remove('panning');
      if(m.tap&&e.type==='pointerup'){
        var p=point(e),x=m.x+(p.x-m.w/2)/m.scale;
        if(m.overview&&x>=0&&x<COLS){
          m.x=x;m.y+=(p.y-m.h/2)/m.scale;
          m.mode='free';m.scale=m.near;
          valleyMapDraw(m);
        }else read(p);
      }
      m.tap=null;
    }
    ['pointerup','pointercancel','lostpointercapture'].forEach(function(type){el.addEventListener(type,end);});
    el.addEventListener('pointerleave',function(e){if(e.pointerType==='mouse')m.probe.hidden=true;});
  }
