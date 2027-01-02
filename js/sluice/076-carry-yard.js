  // A separate save pair, so a return visit finds both vessels wherever
  // the player left them. The starting vessels use ordinary iron and fluid.
  function carryYardStart() {
    if (!CARRY_YARD)return;
    var c=DECK_CENTER_COL-6,r=SKY_ROWS+18,x=(c+.5)*TILE,y=r*TILE;
    for(var i=-10;i<=10;i++)for(var j=-8;j<=4;j++) {
      var top=-6+Math.max(0,Math.abs(i)-5),base=(i<=-5 || i>=5)?-1:0;
      var type=(i===-6 && j===-5 || i===6 && j===-6)?'copper':
        ((j===1 && Math.abs(i)===2) || (j===0 && Math.abs(i)===6))?'iron':
        (j===1 && i===-3 || j===2 && i===3)?'coal':'stone';
      world[r+j][c+i]=(Math.abs(i)<=7 && j>=top && j<base)?null:{type:type,hp:ORES[type].hp};
    }
    for (var row=SKY_ROWS;row<r;row++)world[row][c]=null;
    watershedPockets=watershedPockets.filter(function(p){return Math.abs(p.c-c)>14||Math.abs(p.r-r)>10;});
    mineralDeposits=mineralDeposits.filter(function(p){return Math.abs(p.c-c)>12||Math.abs(p.r-r)>9;});
    function vessel(cx,w,h,type,rows){
      var floor=y-1.5;
      for(var layer=0;layer<2;layer++){
        for(var n=-w;n<=w;n++)castMeltAdd(cx+n*2.4,floor-2.35*layer,0,0,22,true,0,-1);
        for(var sign=-1;sign<=1;sign+=2) for(var k=1;k<=h;k++) {
          var d=k*2.1,reach=2.4*w+Math.sqrt(k)*1.25+.49*k;
          castMeltAdd(cx+sign*(reach-layer*2.15),floor-d,0,0,22,true,-sign,0);
        }
      }
      for(var a=0;a<rows;a++)for(var q=-w+1;q<w;q++)for(var m=0;m<2;m++){
        var px=cx+(2*q+m-.5)*1.25,py=floor-5-a*1.25;
        castStore(px,py,type,castParked);
      }
    }
    vessel(x-77,14,18,4,16);
    vessel(x+79,12,15,3,9);
    castMelt.revision++;castRebuildTiles();mineralLiquidClock=0;
    player.x=player.renderX=x-PLAYER_W/2;
    player.y=player.renderY=y-PLAYER_H;player.vx=player.vy=0;player.onGround=true;player.dir=1;
    tutorialDone=true;upgrades.scoopLevel=1;upgrades.drillLevel=3;
    cargo=['iron','iron'];forgeStock.coal=5;
    lightingInit();terrainChunkCache={};terrainChunkCount=0;
    zoomMode=viewW<960?'out':'in';resize();cam.snap=true;updateCamera();
  }
