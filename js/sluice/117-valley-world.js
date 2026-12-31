  // Two lateral watersheds, a folded stratum under the seam and the routes
  // actually visited by this rig. Only write rock when making a new world.
  var valley=null;
  function valleyPool(c,d,w,h,liquid){
    valley.pools.push({c:c,r:SKY_ROWS+d,w:w,h:h,liquid:liquid});
  }
  function valleyLayout(carve,saved){
    valley=null;buriedShell=null;
    if(!SINGLE_TOWN||COLS!==640)return;
    var v=valley={time:0,clock:0,tiles:new Uint8Array(80*150),opened:0,births:0,
      found:{},rigged:{},pools:[],line:null,anchor:null,echo:0,echoWait:0,landed:false,
      notice:'',noteTime:0,gems:[],cache:new Map()};
    if(saved){
      v.found=saved.found||{};v.rigged=saved.rigged||{};v.opened=saved.opened|0;
      v.births=saved.births|0;v.anchor=saved.anchor||null;v.line=saved.line||null;
      try{
        var bin=atob(saved.chart||'');
        for(var i=0;i<v.tiles.length;i++)v.tiles[i]=bin.charCodeAt(i)&1;
      }catch(_){}
    }
    v.sites=[
      {key:'choir',x:93,d:93,label:'Blue Choir',color:'#91e7ff',hint:'The split ice west of town hums beneath the snow.'},
      {key:'wood',x:550,d:173,label:'Lanternwood',color:'#f8ba66',hint:'Look for amber roots under the great eastern tree.'},
      {key:'shell',x:258,d:477,label:'The Old Shell',color:'#a7eed0',hint:'At the Great Seam, look below the western lip.'},
      {key:'bloom',x:518,d:475,label:'Lumen Well',color:'#efadff',hint:'The furthest roots drink violet water, under the eastern shelf.'}
    ];
    belowSite(carve);
    buriedShell.seen=!!v.found.shell;buriedShell.since=18;
    if(v.found.sight){buriedShell.sight=-60;buriedShell.aura=buriedShell.quiet=0}
    valleyRanges(carve);
    if(carve){
      // A visible seam to chase on either side of the first short shaft.
      // Leave any lucky strike or natural opening intact.
      var sign=(hollowMapSeed&1)?1:-1;
      for(var n=0;n<5;n++){
        var r=SKY_ROWS+10+Math.floor(n*.68),c=DECK_CENTER_COL-6+sign*(n+1);
        var tile=world[r][c];
        if(tile&&(tile.type==='dirt'||tile.type==='stone'))world[r][c]={type:'copper',hp:ORES.copper.hp};
      }
    }
    deepLayout(carve||!saved||!saved.deep,!carve);
  }
  function valleyGenerate(){valleyLayout(true,null)}
  function valleyRestore(state){valleyLayout(false,state)}
  function valleySave(){
    if(!valley)return null;
    var v=valley;
    return {deep:1,line:v.line,chart:btoa(String.fromCharCode.apply(null,v.tiles)),found:v.found,
      opened:v.opened,births:v.births,anchor:v.anchor,rigged:v.rigged};
  }
  function valleyRanges(carve){
    var v=valley;
    function cell(x,y,t){
      if(!carve||x<1||x>=COLS-1||y<3||y>=550)return;
      var r=SKY_ROWS+y,a=world[r][x];
      if(a&&(a.type==='foundation'||a.type==='greatseam'))return;
      world[r][x]=t;
    }
    function ore(c,d,key){
      if(!carve||!ORES[key])return;
      cell(c,d,{type:key,hp:ORES[key].hp});
    }
    function cut(c,d,rx,ry){
      if(!carve)return;
      for(var i=Math.floor(-rx);i<=rx;i++){
        var h=Math.sqrt(Math.max(0,1-i*i/(rx*rx)))*ry;
        if(h<.4)continue;
        for(var j=Math.ceil(-h);j<=h;j++)cell(Math.round(c+i),Math.round(d+j),null);
      }
    }
    function passage(points){
      if(!carve)return;
      for(var j=1;j<points.length;j++){
        var a=points[j-1],b=points[j],dx=b[0]-a[0],dy=b[1]-a[1],len=Math.ceil(Math.hypot(dx,dy)*1.5);
        for(var i=0;i<=len;i++){
          var t=i/len,r=a[2]+t*(b[2]-a[2]),wave=Math.sin(t*Math.PI);
          cut(a[0]+t*dx+wave*Math.sin(t*7+j)*1.7,a[1]+t*dy+wave*Math.cos(t*6-j)*2.1,r*(1+.1*Math.sin(i*.7)),r);
        }
      }
    }
    function basin(c,d,w,h,type){
      for(var i=-1;i<=w;i++){
        for(var j=0;j<h;j++)cell(c+i,d+j,(i===-1||i===w)?STONE_PROTO:null);
        cell(c+i,d+h,STONE_PROTO);cell(c+i,d+h+1,STONE_PROTO);
      }
      valleyPool(c,d,w,h,type);
    }
    // Each wing has short natural openings separated by rock you can choose
    // to break. A tight pinch where the blue ice begins keeps its first cut.
    if(carve){
      for(var x=378;x<=617;x++){
        var length=Math.min(526,400+Math.floor(Math.sqrt(Math.max(0,1-Math.pow((x-497)/120,2)))*118+4*Math.sin(x*.19)));
        for(var d=400;d<length;d++){
          var grain=tileHash01(d,x,2339);
          cell(x,d,Math.sin(d*.29+x*.1)+grain<.4?STONE_PROTO:DIRT_PROTO);
          if(grain<.01)ore(x,d,['platinum','opal','gold','emerald','ruby'][d%5]);
        }
      }
      // Only a few long, branching faults. Keep bends and side chambers on
      // different sides each time the mine is made.
      var random=hollowSeed(hollowMapSeed^0xa16c6b);
      [1,-1].forEach(function(sign){
        for(var j=0;j<8;j++){
          var depth=[33,68,122,178,231,278,322,367][j],c=DECK_CENTER_COL+sign*(91+random()*40);
          var end=DECK_CENTER_COL+sign*(241+random()*52),a=12*random(),length=30+random()*32;
          for(var i=0;i<3;i++){
            var points=[],mid=depth+(random()-.5)*13;
            for(var n=0;n<7;n++){
              var r=1.7+random()*2+Math.max(0,Math.sin(a+n*.83))*1.7;
              d=Math.max(depth-12,Math.min(depth+12,mid+7*Math.sin(a+n*.96)));
              points.push([c,d,r]);
              c+=sign*length/6;
            }
            passage(points);a+=1.93;c+=sign*(10+random()*10);
            if((c-end)*sign>0)break;
          }
        }
      });
    }
    // Western fault. Meet the pale hanging wall, pass under it, then find
    // a way back from the far side through the lower canyon.
    passage([[87,16,3],[94,24,5],[100,39,3],[117,48,6],[129,57,2]]);
    passage([[92,58,4],[85,71,3],[91,85,5],[98,87,4],[131,103,5],[153,108,2]]);
    passage([[76,86,6],[59,95,3],[42,117,4],[38,143,6],[66,156,3],[103,150,4],[113,169,2]]);
    passage([[70,213,3],[49,238,4],[42,267,4],[55,300,7],[72,319,4],[118,327,2]]);
    passage([[78,302,3],[110,294,4],[166,313,3],[187,342,6],[226,349,2]]);
    passage([[103,375,6],[156,381,3],[190,377,6],[215,396,2]]);
    passage([[216,409,3],[192,413,4],[191,429,5],[192,454,4],[197,482,4]]);
    // The climb from the old gold outcrop branches under the former floor.
    passage([[315,403,2],[298,410,3],[293,430,3],[304,455,3],[316,467,3]]);
    passage([[301,411,2],[266,415,4],[247,410,3],[227,411,3]]);
    // Eastern root chamber to the inlet, and a plunge under the basalt.
    passage([[545,18,3],[553,35,4],[564,53,2],[597,66,4],[617,85,2]]);
    passage([[608,99,6],[573,111,2],[563,132,5],[548,151,3],[554,161,3]]);
    passage([[518,136,4],[524,156,5],[542,166,4],[581,161,5],[598,179,4],[586,190,2]]);
    passage([[536,217,4],[542,251,3],[517,277,7],[482,282,3],[465,317,5],[485,336,3]]);
    passage([[582,241,5],[607,269,3],[612,297,4],[592,306,7],[586,334,3],[561,353,6],[528,374,2]]);
    passage([[567,378,3],[555,398,5],[540,435,4],[511,446,8],[483,427,4],[440,420,4]]);
    passage([[401,390,3],[426,400,3],[436,421,5],[429,444,3],[450,464,7],[473,461,3]]);
    passage([[540,433,4],[565,454,7],[542,476,5],[509,497,6],[477,493,3],[462,483,4]]);
    cut(511,459,10,20);cut(459,459,12,9);cut(65,286,11,12);
    function vault(cx,floor,w,ht){
      for(var i=-w;i<=w;i++){
        var roof=Math.floor(floor-ht*(1-.76*Math.pow(i/w,2))+.9*Math.sin(i*.76));
        for(var y=roof;y<floor;y++)cell(cx+i,y,null);
        cell(cx+i,floor,STONE_PROTO);cell(cx+i,floor+1,STONE_PROTO);
      }
    }
    vault(93,93,20,15);vault(550,173,23,19);
    basin(78,93,8,2,0);basin(100,93,5,2,2);basin(539,173,7,2,3);
    cut(515,471,7,5);
    for(var c=516;c<=520;c++){
      for(var y=469;y<475;y++)cell(c,y,null);
      cell(c,475,STONE_PROTO);cell(c,476,STONE_PROTO);
    }
    basin(504,476,12,3,4);basin(37,144,6,2,0);
    ore(510,480,'unobtanium');ore(509,480,'opal');ore(511,481,'painite');
    ore(506,479,'ruby');ore(520,476,'emerald');
    // A signed inlet to the underside of the valley on new and migrated worlds.
    for(var j=0;j<9;j++){
      var col=311-j*2;
      if(carve&&world[409+j][col])ore(col,405+j,j%2?'gold':'opal');
    }
    for(var i=0;i<7;i++){
      var x=81+i*4;
      v.gems.push({x:(x+.5)*32,y:(SKY_ROWS+78)*32,len:[263,397,315,340,273,422,260][i],
        phase:i*2.35,kind:0,wake:0,move:0,vel:0});
    }
    for(i=0;i<13;i++){
      v.gems.push({x:(533+2.8*i+.38*Math.sin(i*11))*32,y:(SKY_ROWS+155)*32,len:[311,418,374,507,338,464,420,316,508,364,487,402,355][i],
        phase:i*.84,kind:1,wake:0,move:0,vel:0});
    }
  }

  // Every source is finite. Seed only after the surface is connected,
  // then hand the whole parcel to the existing liquid storage and solver.
  function valleyWake(v,c,d){
    for(var i=0;i<v.pools.length;i++){
      var p=v.pools[i];
      if(v.opened&(1<<i) || Math.abs(p.r-SKY_ROWS-d)>23 || Math.abs(p.c+p.w/2-c)>28)continue;
      if(!lightArr[(p.r-1)*COLS+p.c+(p.w>>1)])continue;
      v.opened|=1<<i;
      for(var y=p.r*TILE+2;y<(p.r+p.h)*TILE-2;y+=1.25)
        for(var x=p.c*TILE+2;x<(p.c+p.w)*TILE-2;x+=1.25)mineralLiquidPark(p.liquid,x,y);
      mineralLiquidClock=0;
    }
    if(!ENABLE_JELLO)return;
    var places=[[204,447,158],[264,537,294],[84,93,185],[555,173,36],[278,662,26],[285,662,353],[368,885,169],[324,1169,246]];
    for(i=0;i<places.length;i++){
      var a=places[i];
      if(v.births&(1<<i)||Math.abs(c-a[0])>21||Math.abs(d-a[1])>18)continue;
      var r=a[1]+SKY_ROWS-1;
      if(!lightArr[r*COLS+a[0]]||world[r][a[0]]||world[r-1][a[0]])continue;
      var b=surfaceSlimeBuild((a[0]+.5)*TILE,(r+1)*TILE-30,{hue:a[2],seed:.26+i*.18,r:25});
      if(b)v.births|=1<<i;
    }
  }
  function valleyMark(key){
    var v=valley;
    if(!v||v.found[key])return;
    var site=v.sites.find(function(s){return s.key===key});
    v.found[key]=true;
    if(site){
      sfxPlay('discovery',{gain:.58});
      showMsg(site.label+'    ·    M for your map',false,{tag:'DISCOVERY',dur:3.2});
    }
    if(key==='echo'||key==='root'){
      v.notice=key==='echo'?'Land in a tunnel to hear the hollow rock.':'Open M on solid ground to leave a return point.';
      v.noteTime=9;
    }
    saveNow('discovery-'+key);
  }
  function valleyChimes(v,x,y,dt){
    for(var i=0;i<v.gems.length;i++){
      var a=v.gems[i],t=v.time;
      if(Math.abs(x-a.x)>28*TILE||Math.abs(y-a.y)>29*TILE)continue;
      a.tx=a.x+Math.sin(t*.9+a.phase)*(a.kind?13:3)+a.move;
      a.ty=a.y+Math.sqrt(Math.max(0,a.len*a.len-(a.tx-a.x)*(a.tx-a.x)));
      var spray=hollowSpray(a.tx,a.ty,54),near=Math.hypot(x-a.tx,y-a.ty);
      var touch=near<(a.kind?55:48)||spray>.24;
      a.vel+=(-a.move*10-2.1*a.vel+Math.cos(t*.73+a.phase)*10)*dt;
      a.move=Math.max(-70,Math.min(70,a.move+a.vel*dt));
      a.wake=Math.max(0,a.wake-dt);
      if(!a.touching&&touch&&a.wake<.85&&lightArr[Math.floor(a.ty/TILE)*COLS+Math.floor(a.tx/TILE)]){
        a.wake=2.5;a.vel+=Math.max(-220,Math.min(220,player.vx*.7+(spray?135*Math.cos(p3Jet.angle):60)));
        // Longer pendants ring lower. Amber gives a short wood knock,
        // distinct from the suspended ice and the pearl pickup.
        var pitch=Math.sqrt(350/a.len);
        sfxPlay(a.kind?'auger-wood':'ring-collect',{gain:a.kind ? .43 : .48,
          rate:pitch*(a.kind?1.29:.88),jitter:.008,pan:sfxPanAt(a.tx)});
        valleyMark(a.kind?'wood':'choir');valleyMark(a.kind?'root':'echo');
        for(var j=0;j<9;j++)p3Burst(a.tx,a.ty,a.kind?'#ffd184':'#8cffff');
      }
      a.touching=touch;
    }
  }
  // The Choir reveals dark pockets in the rock. Scan only on the landing
  // edge, and time the first return to the advancing ring in valleyEcho.
  function valleyChoirReturn(x,y){
    if(p3Watch||!lightArr)return;
    var row=Math.floor(y/TILE),col=Math.floor(x/TILE);
    var best=Math.pow(.88*430,2),side;
    for(var r=Math.max(SKY_ROWS,row-12);r<=row+12&&world[r];r++){
      for(var c=Math.max(0,col-12);c<=Math.min(COLS-1,col+12);c++){
        if(world[r][c]||lightArr[r*COLS+c])continue;
        var dx=(c+.5)*TILE-x,dy=(r+.5)*TILE-y,d2=dx*dx+dy*dy;
        if(d2<best){best=d2;side=dx;}
      }
    }
    if(side==null)return;
    var distance=Math.sqrt(best),delay=Math.max(.1,distance/430);
    sfxPlay('choir-return',{delay:delay,pan:.61*side/Math.max(TILE,distance),
      gain:.87-.39*delay,rate:1.08-.24*delay});
  }
  function valleyTick(dt){
    if(!valley||lunarActive||bathMode||p3Pane||gamePaused||gameOver)return;
    var v=valley,x=player.x+PLAYER_W*.5,y=player.y+PLAYER_H*.5;
    var c=Math.floor(x/TILE),d=Math.floor(y/TILE-SKY_ROWS);
    v.time+=dt;v.clock-=dt;v.noteTime-=dt;
    if(v.trail>0)v.trail=Math.max(0,v.trail-dt);
    if(v.clock<=0){
      v.clock=.12;
      if(d>=-18){
        for(var j=Math.max(0,(d-9)>>3);j<=Math.min(149,(d+11)>>3);j++)
          for(var i=Math.max(0,(c-14)>>3);i<=Math.min(79,(c+14)>>3);i++)v.tiles[j*80+i]=1;
      }
      valleyWake(v,c,d);
      if(d>540)deepVisit(v,c,d);
      if(d>462&&d<480&&Math.abs(c-511)<10&&lightArr[(SKY_ROWS+474)*COLS+518])valleyMark('bloom');
      if(d>74&&d<94&&Math.abs(c-93)<17&&lightArr[(SKY_ROWS+91)*COLS+93])valleyMark('choir');
      if(d>153&&d<174&&Math.abs(c-550)<19&&lightArr[(SKY_ROWS+171)*COLS+550])valleyMark('wood');
    }
    if(v.found.nursery||v.found.spill)deepTools(v,c,d,dt);
    if(d>61&&d<190&&(c<150||c>485))valleyChimes(v,x,y,dt);
    belowLook(dt);
    if(v.found.echo){
      v.echoWait-=dt;
      if(player.onGround&&!v.landed&&d>2&&v.echoWait<=0&&!drilling){
        v.echo=.88;v.echoX=x;v.echoY=y;v.echoWait=1.8;
        valleyChoirReturn(x,y);
      }
      v.echo=Math.max(0,v.echo-dt);v.landed=player.onGround;
    }
  }
  function valleyCue(){
    if(!valley||bathMode||!p3.hints)return '';
    var v=valley,d=(player.y+PLAYER_H)/TILE-SKY_ROWS,c=(player.x+PLAYER_W/2)/TILE;
    if(v.noteTime>0)return v.notice;
    if(d>500)return deepCue(v,c,d);
    if(d>390){var clue=belowCue();if(clue)return clue}
    if(v.found.choir&&!v.found.echo&&Math.abs(c-93)<16&&d>77&&d<94)
      return 'Brush the blue pendants with the rig or your jet.';
    if(v.found.wood&&!v.found.root&&Math.abs(c-550)<18&&d>153&&d<174)
      return 'Touch a hanging seed or stir it with the jet.';
    if(d>385&&d<=401&&!v.found.shell&&Math.abs(c-DECK_CENTER_COL)<10)return 'Below the west edge of the gold, the rock rings hollow.';
    if(Math.abs(c-93)<9&&d<4&&d>-8&&!v.found.choir)return 'A sound under the ice. Its echo trails down past 70 m.';
    if(Math.abs(c-550)<10&&d<4&&d>-8&&!v.found.wood)return 'The amber roots go deeper than 140 m.';
    if(d<2&&d>-3&&p3.played>70&&p3.played<90&&p3Town())return 'M    Map the valley and retrace your routes.';
    return '';
  }
  function valleyEcho(){
    var v=valley;if(!v||!v.echo||p3Watch)return;
    var g=ctx,rad=(.88-v.echo)*430,x=v.echoX,y=v.echoY;
    var row=Math.floor(y/TILE),col=Math.floor(x/TILE);
    g.save();
    for(var r=Math.max(SKY_ROWS,row-12);r<=row+12;r++){
      for(var c=Math.max(0,col-12);c<=Math.min(COLS-1,col+12);c++){
        if(world[r][c]||lightArr[r*COLS+c])continue;
        var fx=(c+.5)*32,fy=(r+.5)*32;
        var a=Math.max(0,1-Math.abs(rad-Math.hypot(fx-x,fy-y))/100);
        if(a>0){
          g.globalAlpha=.34*a*Math.min(1,v.echo*5);
          hollowGlow(g,fx,fy,37,'#71ddff',1);
          g.fillStyle='#b9f7ff';g.fillRect(fx-3,fy-1,6,2);
        }
      }
    }g.restore();
  }
