  // ?patrol=1&pool=1. The west route runs along a low roof. On the
  // east the same rock face leads down into an ordinary, drainable pool.
  var watchPool = null;
  function watchPreparePool(c,dig){
    watchPool=null;
    if(!watchPractice||!SAVE_DISABLED||!/[?&]pool=1(?:&|$)/.test(location.search))return;
    // Keep the far bank inboard of the touch controls.
    var floor=SKY_ROWS+6,lip=c+(isMobile?3:4);
    watchPool={c:c,r:floor,lip:lip};

    // Close the west cut before it vents the aquifer. Bridge any random
    // gaps along both routes, preserving the vein and stone faces.
    function bank(row,col){
      if(world[row][col])return;
      world[row][col]=DIRT_PROTO;
      delete terrainClearedKinds[row+':'+col];
    }
    for(var r=floor-2;r<floor;r++)
      for(var col=c-7;col<=c-5;col++)bank(r,col);
    for(var x=c-7;x<=c;x++){
      if(x>=c-5)bank(floor,x);
      if(x<c)bank(floor-3,x);
    }
    // A stone lining keeps dry soil from absorbing the fill.
    for(r=floor;r<floor+2;r++){
      world[r][lip-3]=world[r][lip]=STONE_PROTO;
      dig(r,lip-2);dig(r,lip-1);
    }
    for(x=lip-3;x<=lip;x++)world[floor+2][x]=STONE_PROTO;

    // A finite fill at rest density. All movement uses the normal solver.
    var step=LIQUID_CELL*LIQUID_PDELTA;
    for(var py=(floor+2)*TILE-2;py>floor*TILE+6;py-=step)
      for(var px=(lip-2)*TILE+2;px<lip*TILE-2;px+=step)
        addLiquidParticle(0,px,py,0,0);
  }

  function watchStartPool(){
    if(!watchPool)return false;
    var c=watchPool.c,r=watchPool.r;
    watch.fall=36;
    watchBurrow((watchPool.lip+.5)*TILE,(r-.5)*TILE);
    // Turn toward the wall at the closed end rather than the open shaft.
    var left=watchBurrow((c-.5)*TILE,(r-1.5)*TILE);
    if(left&&left.site.face===-4)watchAttach(left,watchBurrowSite(r-2,c-1,4),WATCH_EMERGE);
    watchNote('Practice mine   ·   Hold '+(isMobile?'Drill':'E')+' to strike.',4);
    return true;
  }
