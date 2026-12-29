  // The journal reads the live grid. The map only inks a connected cut in an
  // explored patch, so a deep cavity can't give itself away through a wall.
  var valleyClose=false;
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
    if(op==='zoom'){valleyClose=!valleyClose;p3Open('valley');return;}
    var here=valleyLocation();
    if(op==='plant'){
      if(!valley.found.root||!player.onGround||here.d<2||here.d>1200||!valleyFloor(here))return;
      valley.anchor=here;valley.noteTime=0;saveNow('valley-anchor');sfxPlay('ring-collect');
      p3Open('valley');return;
    }
    var s=valleyRoutes().find(function(a){return a.key===op});
    if(!s||!p3Town()||!p3.recall||here.d>0||!player.onGround)return;
    var pos=valleyFloor(s);if(!pos)return;
    if(s.key!=='anchor'&&s.key!=='line'&&!s.free&&!valley.rigged[s.key]){
      if(!p3.shells)return;
      p3.shells--;valley.rigged[s.key]=true;
    }
    p3Close();surfaceSlimeGrabEnd(undefined,true);siphonStop();
    drilling=null;player.drillGlideLockX=player.drillGlideLockY=null;
    player.drillGlideT=0;player.thrustSpool=0;player.vx=player.vy=0;
    player.renderX=player.x=pos.x;player.renderY=player.y=pos.y;
    valley.noteTime=0;p3.hold=0;cam.snap=true;resetFlightBank();resetLandingFeedback();
    for(var j=0;j<18;j++)p3Burst(player.x+11,player.y+14,s.color);
    sfxPlay('ui-confirm');showMsg(s.label+'    ·    U to winch home');
    saveNow('valley-line');
  }
  function valleyBook(){
    if(!valley)return '<div class="hc-front">No chart for this region.</div>';
    var v=valley,here=valleyLocation(),ashore=p3Town()&&player.onGround&&here.d<=0;
    var trail=valleyRoutes();
    var location=(here.x===DECK_CENTER_COL?'Town':Math.abs(here.x-DECK_CENTER_COL)+' m '+(here.x<DECK_CENTER_COL?'west':'east'))+'   ·   '+(here.d>=0?here.d+' m deep':-here.d+' m up');
    var text='<div class="vl-grid"><div class="vl-chart"><div class="vl-pos">'+location+
      '<button data-hc="route-zoom">'+(valleyClose?'Whole valley':'Near rig')+'</button></div>'+
      '<canvas width="1400" height="1248" id="valley-paper" aria-label="Mine cross-section. Your rig is the gold circle. Explored tunnels are mint."></canvas>'+
      '<div class="vl-key"><span>● &nbsp;Rig</span><span>━ &nbsp;Open ground</span><span>◆ &nbsp;Discovery</span></div></div><article>';
    if(trail.length){
      text+='<small>Return lines</small><p>'+(p3.recall?(ashore?'U from a ledge leaves a free line. Spend a shell to keep a discovery linked.':'Stand in town to ride a line from the surface.'):'Fit the rescue winch in town to use these routes.')+'</p>';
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
    if(!trail.length)text+='<h4>Reading the chart</h4><p>Follow the pale marks left by your tunnels. Find a landing in a distant cavern to open a return line.</p>';
    if(hollowsNext())text+='<h4>Mineral trail</h4><p>'+hollowsNext().rumor+'</p>';
    return text+'</article></div>';
  }
  function valleyPlot(){
    var el=document.getElementById('valley-paper');if(!el||!valley)return;
    var g=el.getContext('2d'),here=valleyLocation(),v=valley;
    var w=valleyClose?138:640,h=valleyClose?115:1200;
    var left=Math.floor(Math.min(640-w,Math.max(0,here.x-w/2)));
    var top=Math.floor(Math.min(1200-h,Math.max(0,here.d-h/2)));
    var px=633/w,py=518/h;
    function X(x){return 48+(x-left+.5)*px}
    function Y(y){return 61+(y-top)*py}
    g.scale(2,2);
    g.fillStyle='#0d1a21';g.fillRect(0,0,700,624);
    g.save();g.beginPath();g.rect(48,0,634,580);g.clip();
    var tints=['#302c26','#283036','#1f2931','#1d3441','#372a2d','#30232d','#3e3027','#152e43','#221e3b'];
    var stops=[0,60,130,200,270,340,550,760,990,1200],seed=hollowSeed(8816);
    for(var i=0;i<tints.length;i++){
      var y1=Y(stops[i]),y2=Y(stops[i+1]);
      if(y1>580||y2<61)continue;
      g.fillStyle=tints[i];g.fillRect(48,Math.max(61,y1),634,y2-Math.max(61,y1)+1);
      for(var j=0;j<29;j++){
        var ty=y1+(y2-y1)*j/29;
        if(ty<61||ty>602)continue;
        g.beginPath();
        for(var x=48;x<=696;x+=6){
          var y=ty+Math.sin(.034*x+i)*5+2*Math.sin(.08*x-j*.18)+seed();
          g.lineTo(x,y);
        }
        g.strokeStyle=j%3?'#ffffff07':'#060e1855';g.lineWidth=1.3;g.stroke();
      }
    }
    if(!top){
      for(var k=0;k<3;k++){
        g.beginPath();g.moveTo(48,61);
        for(x=48;x<=685;x+=3)g.lineTo(x,46+k*6+Math.sin(x*.06+k)*7+Math.sin(x*.19)*2+seed()*5);
        g.lineTo(685,61);g.fillStyle=['#294956','#356369','#477773'][k];g.fill();
      }
      hollowLine(g,48,61,684,61,'#87baa2',1.8);
    }
    g.fillStyle='#000c12aa';
    for(var c=left;c<left+w;c++){
      for(var d=Math.max(top,400);d<top+h;d++){
        var cell=world[SKY_ROWS+d][c];
        if(cell&&cell.type==='bedrock'){
          var start=d;
          while(d+1<top+h&&world[SKY_ROWS+d+1][c]&&world[SKY_ROWS+d+1][c].type==='bedrock')d++;
          g.fillRect(X(c)-px/2,Y(start),px+.3,Y(d+1)-Y(start));
        }
      }
    }
    for(var d=top;d<top+h;d++){
      var r=d+SKY_ROWS;
      for(c=left;c<left+w;c++){
        if(world[r][c]||!lightArr[r*COLS+c])continue;
        var dug=terrainClearedKinds[r+':'+c];
        if(!dug&&!v.tiles[(d>>3)*80+(c>>3)])continue;
        g.fillStyle=dug?'#ffdfa6':'#82cbaa';g.fillRect(X(c)-px/2,Y(d),px+.55,py+.55);
      }
    }
    g.restore();g.font='13px Menlo,monospace';g.textAlign='right';
    var step=valleyClose?20:100;
    for(var j=Math.ceil(top/step)*step;j<=top+h;j+=step){
      g.fillStyle='#9eb1b4';g.fillText(j+'m',42,Y(j)+4);
      hollowLine(g,48,Y(j),681,Y(j),'#b8d0cd28',1);
    }
    g.textAlign='center';
    function pin(c,d,label,color){
      if(c<left||c>=left+w||d<top||d>top+h)return;
      var x=X(c),y=Y(d);hollowDisk(g,x,y,7,'#132431');
      hollowPoly(g,[x-5,y,x,y-6,x+5,y,x,y+6],color);
      if(label){
        var lx=Math.max(113,Math.min(616,x)),ly=y<90||y>552?y-22:y+22;
        g.font='bold 15px Helvetica,Arial';var width=g.measureText(label).width;
        g.fillStyle='#13232ced';g.fillRect(lx-width/2-6,ly-14,width+12,19);
        g.fillStyle=color;g.fillText(label,lx,ly);
      }
    }
    pin(DECK_CENTER_COL,0,'Town','#fae7c7');
    pin(93,0,'West ridge','#92e0f0');pin(550,0,'East grove','#ffbd76');
    hollowsSites.forEach(function(s){if(s.visited)pin(s.c,s.depth-2,valleyClose?s.name:'',s.pal[2])});
    var stopsHere=valleyRoutes();
    stopsHere.forEach(function(s){
      if((s.key==='anchor'||s.key==='line')&&stopsHere.some(function(a){return a!==s&&Math.abs(a.x-s.x)*px<82&&Math.abs(a.d-s.d)*py<22}))return;
      pin(s.x,s.d,s.label,s.color);
    });
    if(seamComplete)pin(DECK_CENTER_COL,398,'The Break','#e3bbff');
    x=X(here.x);y=Y(Math.max(top,Math.min(top+h,here.d)));
    hollowDisk(g,x,y,10,'#f9b256');hollowDisk(g,x,y,7,'#193036');hollowDisk(g,x,y,4,'#ffdb96');
    g.textAlign='left';g.fillStyle='#a1b4af';g.font='14px Menlo,monospace';
    g.fillText('W',48,606);g.textAlign='right';g.fillText('E',682,606);
    g.textAlign='center';g.fillText('←    '+w+' m    →',363,606);
  }
