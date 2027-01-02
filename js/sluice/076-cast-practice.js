  // Disposable, ordinary mine terrain. The drill can widen the mould,
  // open the bottom or start a second casting. Both save slots stay closed.
  function castPracticeStart() {
    if (!SAVE_DISABLED || !/[?&]casting=1(?:&|$)/.test(location.search)) return;
    var left=DECK_CENTER_COL-6, rim=SKY_ROWS+18;
    for(var c=left-8;c<=left+12;c++){
      var height=c<left || c>left+4?0:c===left || c===left+4?1:2;
      for(var r=rim-7;r<=rim+4;r++){
        var side=c-left;
        var roof=side===-3||side===6 ? 2 : side<0||side>4 ? 3 : side===2||side===1 ? 5 : 4;
        var open=r<rim+height && r>=rim-roof && side>=-4 && side<=7;
        if (c===left-1) open=r<rim;
        var ore=(r===rim+3 && side>=1 && side<=3) || (side===-3 && r===rim-3) || (side===-4 && r===rim-4)?'iron':
          (r===rim+1 && side===-2) || (side===-3 && r===rim)?'coal':
          (side===6 && r===rim-3) || (side===5 && r===rim-4)?'copper':'stone';
        world[r][c]=open?null:{type:ore,hp:ORES[ore].hp};
      }
    }
    for (var row=SKY_ROWS;row<rim;row++) world[row][left-1]=null;
    watershedPockets=watershedPockets.filter(function(p){return Math.abs(p.c-left)>14||Math.abs(p.r-rim)>10;});
    mineralDeposits=mineralDeposits.filter(function(d){return Math.abs(d.c-left)>12||Math.abs(d.r-rim)>9;});
    player.x=player.renderX=left*TILE-PLAYER_W/2-1;
    player.y=player.renderY=rim*TILE-PLAYER_H;
    player.vx=player.vy=0;player.onGround=true;player.dir=1;
    cargo=['iron','iron','iron','iron'];forgeStock.coal=7;
    upgrades.scoopLevel=1; upgrades.drillLevel=3;
    siphon.tank[4]=1850;siphon.tank[3]=1250;siphon.selected=4;
    tutorialDone=true; castRig.practice=true; castRig.armed=true;
    lightingInit(); terrainChunkCache={}; terrainChunkCount=0;
    zoomMode=viewW<960?'out':'in'; resize();cam.snap=true;updateCamera();
  }
