  // Beneath the old valley there is still a bed of unbroken rock in v30
  // saves. No excavated cell or player-owned structure is written over.
  function deepLayout(carve,importing){
    var v=valley,seed=hollowMapSeed^0x76bc13;
    v.sites.push(
      {key:'nursery',label:'Shell Beds',x:281,d:662,color:'#ffc583',deep:438,hint:'Follow the ochre ribs west below 550 m. The little ones still move.'},
      {key:'spill',label:'The Spillway',x:364,d:885,color:'#91e6ff',deep:665,hint:'Look east under the blue ice. A narrow shelf holds the water back.'},
      {key:'sky',label:'The Other Sky',x:324,d:1169,color:'#ffa59d',deep:929,free:true,hint:'Under town, the last stars are falling up.'}
    );
    // The sealed basins register in the same order on load. Only wet a
    // basin the first time its lip sees daylight through an open shaft.
    valleyPool(347,872,11,3,0);
    valleyPool(373,884,7,2,2);
    valleyPool(246,726,6,2,3);
    if(!carve)return;
    var rand=hollowSeed(seed),base=SKY_ROWS;
    var changed=importing?new Uint8Array(150*COLS):null;
    function get(x,d){return world[d+base][x]}
    function put(x,d,obj){world[d+base][x]=obj}
    function ore(x,d,id){
      var t=get(x,d);
      if(t&&(t.type==='stone'||t.type==='dirt'))put(x,d,{type:id,hp:ORES[id].hp,shiny:tileHash01(x,d,seed+70)<.037});
    }
    var tables=[
      ['opal','obsidian','gold','cobalt','ruby','emerald','platinum','peridot'],
      ['fossil','amber','fossil','gold','peridot','opal','platinum','painite'],
      ['cobalt','lapis','methaneice','turquoise','opal','tanzanite','diamond','painite'],
      ['amethyst','ruby','obsidian','tanzanite','diamond','platinum','painite','unobtanium']
    ];
    // Long folds of soft sediment between ribs of stone. The old wings
    // join below their previous floor, leaving the bath room in its rock.
    for(var d=400;d<1200;d++){
      var a=Math.min(1,(d-400)/153),b=Math.max(0,(d-1075)/125);
      var west=Math.round(311-a*221+12*Math.sin(d*.046)*a+38*b);
      var east=Math.round(326+a*235+14*Math.cos(d*.036)*a-51*b);
      var band=d<550?0:d<760?1:d<990?2:3;
      for(var x=west;x<=east;x++){
        var old=get(x,d);
        if(!old||old.type!=='bedrock')continue;
        if(changed&&d<550)changed[(d-400)*COLS+x]=1;
        var noise=tileHash01(x,d,seed),tilt=band===2?x*.43-d*.08:d*.41+x*.12;
        var fold=Math.cos(tilt+1.9*Math.sin(x*.079+d*.023))+Math.sin(d*.12-x*.11)*.7;
        put(x,d,fold+noise<(band===0?.39:.54)?STONE_PROTO:DIRT_PROTO);
        if(noise<.012){
          var n=tileHash01(x,d,seed+73);
          ore(x,d,tables[band][Math.min(7,Math.floor(n*n*8))]);
        }
      }
    }
    function cut(x,d,rx,ry){
      for(var i=Math.ceil(x-rx);i<=x+rx;i++){
        var h=Math.sqrt(Math.max(0,1-(i-x)*(i-x)/(rx*rx)))*ry;
        for(var j=Math.ceil(d-h);j<=Math.min(1199,d+h);j++){
          if(j<400||i<76||i>579||(j<550&&(i<311||i>326)))continue;
          if(changed&&j<550&&!changed[(j-400)*COLS+i])continue;
          var t=get(i,j);
          if(t&&t.type!=='bedrock'&&!t.bore&&t.hp===ORES[t.type]?.hp)put(i,j,null);
        }
      }
    }
    function run(points,wobble){
      for(var k=1;k<points.length;k++){
        var p=points[k-1],q=points[k],len=Math.ceil(Math.hypot(q[0]-p[0],q[1]-p[1]));
        for(var i=0;i<=len;i++){
          var t=i/len,w=Math.sin(t*Math.PI)*(wobble||0);
          var r=p[2]+(q[2]-p[2])*t+.32*Math.sin(i*.6);
          cut(p[0]+t*(q[0]-p[0])+w*Math.sin(i*.23+k),p[1]+t*(q[1]-p[1])+w*Math.cos(i*.22),r,r);
        }
      }
    }
    function shelf(x,d,span){
      for(var i=x-span;i<=x+span;i++){
        put(i,d,STONE_PROTO);put(i,d+1,STONE_PROTO);
        for(var j=d-4;j<d;j++)put(i,j,null);
      }
    }
    // Broken talus under the edges makes ledges part of the valley.
    // A plug always has open space underneath, even on a dense seed.
    function shoulder(x,y,side,len,depth){
      for(var i=0;i<len;i++){
        var c=x+side*i,span=Math.floor(depth*Math.pow(1-i/len,.78)+1.45*tileHash01(c,y,743));
        for(var k=0;k<span;k++)put(c,y+k,k===0||tileHash01(c,y+k,748)>.34?STONE_PROTO:DIRT_PROTO);
      }
    }
    function basin(x,d,w,h){
      for(var i=x-1;i<=x+w;i++){
        for(var y=d-2;y<d+h;y++)put(i,y,(i===x-1||i===x+w)&&y>=d?STONE_PROTO:null);
        put(i,d+h,STONE_PROTO);
      }
    }
    // The fast vertical dig meets inclined layers of flint. Open gaps
    // never require items. A charge can cut directly through a lip, and
    // the natural shafts below punch additional routes through the folds.
    // Keep the lower end close to air for a running takeoff.
    var ridge=hollowSeed(seed^0xd3cc);
    [573,617,690,742,807,841,923,975,1039,1099,1135].forEach(function(level,k){
      var c=108+Math.floor(ridge()*24);
      while(c<511){
        var span=22+Math.floor(ridge()*58),tilt=(k%2?1:-1)*(.12+ridge()*.13);
        var phase=ridge()*6;
        for(var j=0;j<span;j++){
          var x=c+j,y=level+Math.floor((j-span*.5)*tilt+2*Math.cos(j*.16+phase));
          if(x>519||get(x,y)?.type==='bedrock')continue;
          put(x,y,{type:'barrier',hp:ORES.barrier.hp});
          if(j>2&&j<span-3&&Math.cos(j*.26+phase)>.05)put(x,y+1,{type:'barrier',hp:ORES.barrier.hp});
          if(j===span-2||j===2)ore(x,y-1,level<760?'amber':level<990?'tanzanite':'ruby');
        }
        c+=span+7+Math.floor(ridge()*17);
      }
    });
    // From the cracked floor, thread the old shell or cut down the
    // eastern side of the drop. Both routes meet the sediment fan.
    run([[319,402,2],[320,427,3],[315,452,3],[316,475,3]],.8);
    run([[318,492,3],[322,512,4],[316,545,3],[306,568,5],[269,597,3]],1.1);
    // Every seed has different branching faults and small mineral pockets.
    // The shortest paths are usually diagonal, interrupted by ribs to cut.
    for(var j=0;j<52;j++){
      var x=151+Math.floor(rand()*350),d=568+Math.floor(rand()*530);
      var sign=rand()<.5?-1:1;
      for(var i=0;i<4;i++){
        var end=x+sign*(9+rand()*16),floor=d+(rand()-.28)*27;
        if(floor<557||floor>1150||end<126||end>530)break;
        run([[x,d,1+rand()*2],[end,floor,2+rand()*3]],1.8);
        x=end;d=floor;
      }
      cut(x,d,5,4);
      var type=tables[d<760?1:d<990?2:3][2+Math.floor(rand()*6)];
      for(var n=0;n<4;n++)ore(Math.round(x+n*.7),Math.floor(d+5+n*.54),type);
    }
    run([[460,554,3],[419,584,6],[385,606,3],[355,607,5],[316,622,3],[279,640,4]],1.6);
    run([[267,567,3],[232,597,5],[207,619,2],[255,631,4],[273,658,5]],2.5);
    run([[329,565,3],[316,598,4],[317,618,5]],1.4);
    cut(281,650,26,15);
    shelf(281,662,15);
    run([[297,653,4],[314,679,6],[302,702,3],[251,722,4],[205,707,3]],2.1);
    run([[254,735,4],[280,756,5],[322,776,3],[352,795,4]],2);
    basin(246,726,6,2);
    for(i=0;i<7;i++)ore(273+i*3,663+(i%3),i===3?'painite':'fossil');
    // Glacial crevasses. One continuous downrush, one sheltered stair
    // and isolated cisterns players can drain through a single plug.
    run([[354,792,2],[351,820,4],[346,842,2],[351,870,5]],.92);
    run([[321,774,3],[302,834,3],[325,859,3],[348,865,4]],1.1);
    run([[397,777,2],[390,832,4],[373,868,4]],1.6);
    cut(364,875,28,15);
    run([[350,878,4],[358,906,3],[348,929,6],[379,946,3]],1.1);
    run([[387,874,5],[422,905,6],[436,943,4],[484,948,5]],1.8);
    shelf(364,885,5);
    basin(347,872,11,3);basin(373,884,7,2);
    shoulder(345,872,-1,10,14);shoulder(346,875,1,5,10);
    shoulder(358,875,-1,5,6);shoulder(369,886,-1,10,8);
    shoulder(380,886,-1,9,13);shoulder(381,884,1,12,17);
    // A loose lens of methane ice frames the single diamond plug.
    ore(345,874,'methaneice');ore(346,877,'cobalt');ore(348,876,'methaneice');
    ore(352,875,'diamond');ore(353,875,'methaneice');ore(357,877,'methaneice');
    ore(366,886,'tanzanite');ore(365,887,'tanzanite');ore(368,888,'tanzanite');
    run([[346,940,2],[321,960,4],[315,995,5],[285,1027,2]],1.5);
    // Falling-star tracks. The broad lower bowl collects all three
    // trails. The dry lip on each side remains a safe winch destination.
    for(i=-1;i<=1;i++){
      var c=331+i*89;
      run([[c,1017,2],[c-i*12,1057,5],[c-i*47,1092,3]],1.3);
      run([[c-i*50,1103,2],[331+i*14,1132,4],[331,1160,8]],1.5);
      for(j=0;j<6;j++)ore(c-i*48+j%3,1096+Math.floor(j/3),j===3?'unobtanium':'ruby');
    }
    cut(331,1157,39,20);cut(331,1179,17,19);
    shelf(314,1169,13);shelf(348,1169,13);
    run([[331,1164,4],[331,1199,5]],0);
    shoulder(301,1171,1,26,28);shoulder(361,1171,-1,26,28);
    for(var p of [[318,1172],[320,1170],[321,1171],[323,1174],[316,1173],[320,1174]])ore(p[0],p[1],'tanzanite');
    for(var p of [[337,1170],[340,1171],[341,1172],[341,1174],[344,1171],[349,1173]])ore(p[0],p[1],'platinum');
    ore(319,1171,'unobtanium');ore(343,1172,'painite');
  }
  function deepVisit(v,c,d){
    for(var i=4;i<v.sites.length;i++){
      var s=v.sites[i];
      if(Math.abs(c-s.x)<20&&d>s.d-20&&d<s.d+3&&lightArr[(SKY_ROWS+s.d-1)*COLS+s.x])valleyMark(s.key);
    }
    if(d>=1197&&Math.abs(c-331)<=5)deepCross(v);
  }
  function deepTools(v,c,d,dt){
    // These are learned by doing. The same effects then work in any
    // shaft, including one the player fills or populates themselves.
    if(v.found.nursery&&d>0&&ENABLE_JELLO){
      for(var i=0;i<jelloBodies.length;i++){
        var b=jelloBodies[i];
        if(!b.surfaceSlime||Math.abs(b.cx-player.x-11)>49||Math.hypot(b.cx-player.x-11,b.cy-player.y-13)>b.surfaceSlime.radius+19)continue;
        if(!v.found.mend){
          v.notice='Soft landing    ·    Rest against a slime to mend the hull.';v.noteTime=8;
          valleyMark('mend');sfxPlay('ring-collect');
        }
        if(player.hull<getMaxHull()){
          player.hull=Math.min(getMaxHull(),player.hull+32*dt);
          if(Math.random()<dt*18)p3Burst(player.x+11,player.y+13,'#ffba71');
        }
        break;
      }
    }
    if(v.found.spill&&d>1&&player.waterFrac>.36&&!drilling){
      if(!v.found.turbine){
        v.notice='Water drive    ·    Dip the rig in water to recharge underground.';v.noteTime=8;
        valleyMark('turbine');sfxPlay('ring-collect');
      }
      if(player.fuel<maxFuel){
        player.fuel=Math.min(maxFuel,player.fuel+dt*player.waterFrac*14);
        if(Math.random()<dt*14)p3Burst(player.x+11,player.y+13,'#71eeff');
      }
    }
  }
  function deepCue(v,c,d){
    var cell=world[SKY_ROWS+Math.floor(d+.06)]?.[Math.floor(c)];
    if(cell&&cell.type==='barrier')return 'Black flint    ·    Follow the slope to an opening, or set a charge with 1 or 2';
    if(v.found.nursery&&!v.found.mend&&Math.abs(c-281)<27&&Math.abs(d-659)<15)return 'Touch a little one with your rig. Watch the hull.';
    if(v.found.spill&&!v.found.turbine&&Math.abs(c-353)<26&&Math.abs(d-875)<18)return 'Dip the rig in the hanging pool. Watch the fuel gauge.';
    if(d>1165&&Math.abs(c-331)<4)return 'Let the valley go.';
    if(d>1150){
      if(Math.abs(c-331)<23)return 'Drop between the two ledges. Follow the falling stars.';
      return c<331?'Stars rise out of the rock to the east.':'Stars rise out of the rock to the west.';
    }
    if(d>1040)return c<322?'The trails bend east beneath town.':'Follow the long streaks below town.';
    if(d>850&&d<887&&Math.abs(c-358)<24)return 'Cut the thin shelf under the blue pool and ride the spill.';
    if(d>738&&d<830)return c<352?'The ice splits to the east.':'A cold current runs down the narrow shafts.';
    if(d<650&&c>290)return 'Follow the ribs down and west. Listen for the little ones.';
    return '';
  }
  function deepCross(v){
    var first=!v.found.crossed;
    v.found.crossed=true;v.trail=4.5;
    v.found.sky=true;depthRecord=Math.max(1200,depthRecord);
    surfaceSlimeGrabEnd(undefined,true);siphonStop();
    drilling=null;player.drillGlideT=0;player.drillGlideLockX=player.drillGlideLockY=null;
    player.x=player.renderX=(DECK_CENTER_COL+8.5)*TILE-PLAYER_W/2;
    player.y=player.renderY=(SKY_ROWS-58)*TILE;
    player.vx=0;player.vy=90;player.thrustSpool=0;player.onGround=false;
    cam.snap=true;resetFlightBank();resetLandingFeedback();
    player.fuel=maxFuel;
    for(var n=0;n<36;n++)p3Burst(player.x+11,player.y+13,n%2?'#ffd07f':'#ff8d92');
    v.noteTime=14;v.notice='Starfall    ·    Hard landings no longer damage your rig.';
    sfxPlay('discovery',{gain:1.1});
    showMsg(first?'You fell through the valley.':'Back under the sun.',false,{tag:'THE OTHER SKY',dur:4});
    saveNow('other-sky');
  }
