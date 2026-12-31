  // New slots protect mines that are still being played in the narrow build.
  // Import once per origin. A wiped game must never resurrect an old valley.
  function valleyLegacySave() {
    if (!SINGLE_TOWN || WORLD_COLS !== 640) return null;
    try { if (localStorage.getItem('sluice.valley.started')) return null; }
    catch(e){ return null; }
    var chosen=null;
    ['sluice.hollow.v4.a','sluice.hollow.v4.b'].forEach(function(key){
      try {
        var s=JSON.parse(localStorage.getItem(key));
        if (s && s.v===3 && s.world && s.world.rows===TOTAL_ROWS && s.world.cols===320 &&
            (!chosen || s.n>chosen.n)) chosen=creekParticles(s,creekUnpack);
      } catch(e){}
    });
    return chosen;
  }

  function valleyExpandSave(source,dec) {
    // Use a new envelope to avoid shifting a re-used in-memory save twice.
    var env=JSON.parse(JSON.stringify(source));
    var n=(WORLD_COLS-env.world.cols)/2,dx=n*TILE;
    // Only the two new wings and what used to be bedrock are generated.
    // The old station, tunnels, damaged tiles and the internal bath remain intact.
    init(null, true);
    // The surrounding valley and the deep floor already exist after
    // init. Keep their marker when overlaying the narrow surface save.
    env.valley=valleySave();
    for(var r=0;r<SKY_ROWS+400;r++){
      if(!dec.grid[r] || dec.grid[r].length!==320)throw Error('Incomplete valley');
      for(var c=0;c<320;c++)world[r][c+n]=dec.grid[r][c];
    }
    for(r=BATH_TOP_ROW;r<=BATH_BOT_ROW+1;r++)
      for(c=8;c<=55;c++)world[r][c]=dec.grid[r][c];
    var clear={};
    Object.keys(dec.clearedKinds).forEach(function(k){
      var a=k.split(':'),x=Number(a[1])+(Number(a[0])<BATH_TOP_ROW?n:0);
      clear[a[0]+':'+x]=dec.clearedKinds[k];
    });
    dec.clearedKinds=clear;dec.grid=world;
    function move(p){
      if(!p)return;
      if(Number.isFinite(p.x))p.x+=dx;
      if(Number.isFinite(p.home))p.home+=dx;
      if(Number.isFinite(p.departX))p.departX+=dx;
    }
    move(env.player);
    var silos=env.bathhouse&&env.bathhouse.silos;
    if(silos&&Number.isFinite(silos.siteX)&&silos.siteX>=0)silos.siteX+=dx;
    if(env.siphon)move(env.siphon.passenger);
    if(env.surfaceSlimes)(env.surfaceSlimes.residents||[]).forEach(move);
    if(env.skySlimes)(env.skySlimes.slimes||[]).forEach(move);
    var rainState=env.rain;
    if(rainState){
      var water=rainState.water||[],snowState=rainState.snow;
      for(var j=0;j<water.length;j+=2)water[j]+=dx;
      if(snowState){
        var snowData=snowState.particles||[];
        for(j=0;j<snowData.length;j+=4)snowData[j]+=dx;
        (snowState.grains||[]).forEach(function(p){p[0]+=dx});
        if(snowState.field)snowState.field.wind+=dx;
      }
    }
    (env.ponds||[]).forEach(function(p){p.cL+=n;p.cR+=n});
    if(env.watershed)(env.watershed.pockets||[]).forEach(function(p){
      p[0]+=n;if(p[5])p[5].c+=n;
    });
    var minerals=env.mineralLiquids;
    if(minerals){
      (minerals.deposits||[]).forEach(function(p){p.c+=n});
      // mineralLiquidRestore re-bins by position. Bath parcels keep local room coordinates.
      Object.values(minerals.parked||{}).forEach(function(a){
        for(var i=1;i<a.length;i+=3)if(a[i+1]<(BATH_TOP_ROW-2)*TILE)a[i]+=dx;
      });
    }
    // Only include new regions' ponds. Never refill a lake in the old footprint.
    if(rainState&&rainState.enabled&&env.watershed&&env.ponds){
      var extra=surfacePonds.filter(function(p){return p.cR<n || p.cL>=n+320});
      extra.forEach(function(p){
        env.ponds.push({cL:p.cL,cR:p.cR,d:p.d,rainFed:true});
        env.watershed.banks.push(p.beds);
      });
      for(var i=0;i<rain.parked.length;i+=2){
        var x=rain.parked[i];
        if(x<n*TILE||x>=(n+320)*TILE)rainState.water.push(x,rain.parked[i+1]);
      }
    }
    return env;
  }
