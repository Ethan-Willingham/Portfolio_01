  // A disposable visit for trying the counter without touching either save.
  var storePreview=SAVE_DISABLED && /[?&]delivery=1(?:&|$)/.test(location.search);
  var storePreviewPending=storePreview;
  function storePreviewStart(){
    if(!storePreviewPending)return;
    if(devMode)setDevMode(false);
    p3.oreSales=BATH_TRADE;
    money=975;
    player.x=player.renderX=(nearestTownStationCol()+.5)*TILE-PLAYER_W/2;
    player.y=player.renderY=DECK_ROW*TILE-PLAYER_H;
    player.vx=player.vy=0;
    player.onGround=true;
    cam.snap=true;
    updateCamera();
  }

  // These are permanent additions to the catalogue. All tiers of a stocked
  // part still follow the normal upgrade ladder. A depth alternative keeps
  // safety equipment ahead of the ice (200 m) and hot rock (270 m).
  var STORE_DELIVERIES = [
    {page:'rig', key:'scoop', sales:50},
    {page:'supply', key:'reserveFuel', sales:200, depth:45},
    {page:'rig', key:'hull', sales:250, depth:42},
    {page:'rig', key:'pump', sales:350},
    {page:'supply', key:'bombSmall', sales:500, depth:60},
    {page:'rig', key:'signal', shell:true},
    {page:'rig', key:'booster', sales:700, depth:72},
    {page:'supply', key:'teleporter', sales:850, depth:80},
    {page:'rig', key:'recall', sales:1050, depth:85},
    {page:'supply', key:'balloon', sales:1450, depth:100},
    {page:'rig', key:'dive', sales:1800, depth:110},
    {page:'supply', key:'bombLarge', sales:2500, depth:125},
    {page:'rig', key:'vert', sales:3500, depth:140},
    {page:'rig', key:'heat', sales:6000, depth:165},
    {page:'rig', key:'shield', sales:14000, depth:225},
    {page:'exhaust', key:'exhaust:copperhead', sales:900},
    {page:'exhaust', key:'exhaust:dragon', sales:2000},
    {page:'exhaust', key:'exhaust:velvet-rope', sales:4500},
    {page:'exhaust', key:'exhaust:countercurrent', sales:9000},
    {page:'exhaust', key:'exhaust:witchfire', sales:18000},
    {page:'exhaust', key:'exhaust:spiral-kiln', sales:36000},
    {page:'exhaust', key:'exhaust:prismatic', sales:72000}
  ];
  if(ENABLE_OIL)STORE_DELIVERIES.push({page:'rig',key:'oil',sales:4000,depth:150});
  // The rainbow recipe comes from a separate, optional smoke bank.
  STORE_DELIVERIES=STORE_DELIVERIES.filter(function(d){
    return d.page!=='exhaust'||rigExhaustGet(d.key.slice('exhaust:'.length));
  });
  var storeGates=Object.create(null);
  STORE_DELIVERIES.forEach(function(d){storeGates[d.key]=d;});

  // A pre-delivery save keeps the entire selection it could browse, even
  // if the player hadn't bought it. Do this once, before lending a dev rig.
  function storeLegacyStock(){
    var mill=millOpenForTrade(), baths=bathsOpenForTrade();
    var stock=mill||depthRecord>=42, deep=baths||depthRecord>=65;
    return STORE_DELIVERIES.filter(function(d){
      if(d.page==='supply')return stock;
      if(d.page==='exhaust')return mill;
      if(d.key==='scoop')return true;
      if(d.key==='pump')return mill||p3.pump;
      if(d.key==='recall'||d.key==='signal')return baths||p3.shells||p3.earned||p3.recall||p3.signal;
      return ['hull','booster','dive'].includes(d.key)?stock:deep;
    }).map(function(d){return d.key;});
  }
  function storeOpened(key){
    return p3.oldTown || p3.openedStock.includes(key);
  }
  function storeArrived(d){
    return (d.sales && p3.oreSales>=d.sales) || (d.depth && depthRecord>=d.depth) ||
      (d.shell && (p3.earned>0 || p3.shells>0));
  }
  function storeAvailable(key){
    var d=storeGates[key];
    return !d || storeOpened(key) || !!storeArrived(d);
  }
  function storeSealed(key){
    return !!storeGates[key] && !storeOpened(key) && !!storeArrived(storeGates[key]);
  }
  function storeIncoming(page){
    return STORE_DELIVERIES.find(function(d){
      return d.page===page && !storeOpened(d.key) && storeArrived(d);
    });
  }
  function storeHasShelf(page){
    return STORE_DELIVERIES.some(function(d){return d.page===page && (storeOpened(d.key)||storeArrived(d));});
  }
  function storeGoal(d){
    if(d.shell)return 'Earn your first shell';
    return 'Sell '+storeBalance(d.sales)+' more in ore'+(d.depth?' or reach '+d.depth+' m':'');
  }
  function storePartHint(key,name){
    return storeGoal(storeGates[key])+' to unlock the '+name+'.';
  }
  function storeNextDelivery(page){
    var next,progress=-1;
    STORE_DELIVERIES.forEach(function(d){
      if(d.page!==page||storeOpened(d.key)||storeArrived(d))return;
      var fraction=Math.max(d.sales?p3.oreSales/d.sales:0,d.depth?depthRecord/d.depth:0);
      if(fraction>progress){next=d;progress=fraction;}
    });
    if(!next)return '';
    return '<div class="store-next">'+p3Icon('cargo')+'<div><small>Next crate</small>'+storeGoal(next)+
      '<i aria-hidden="true" style="--progress:'+Math.floor(progress*100)+'%"></i></div></div>';
  }
  function storeNewBadge(){
    return '<em class="store-new">NEW</em>';
  }
  function storeCrateButton(action,key){
    var d=storeGates[key];
    var milestone=d.shell?'First shell':p3.oreSales>=d.sales?cargoPrice(d.sales)+' in ore sales':'Reached '+d.depth+' m';
    return '<button class="store-crate" data-hc="'+action+'" aria-pressed="false" title="Open for free">'+p3Icon('cargo')+
      '<span>Open crate<small>'+milestone+'</small></span>'+storeNewBadge()+'</button>';
  }

  // A badge on a tab opens its first delivery. A crate in the list opens
  // just that row. Going back to the counter or inspecting another part
  // never acknowledges a shipment or spends money.
  function storeBrowse(page,choice){
    if(!atStoreCounter() || !siphonAvailable() || bathFading || !p3UI)return;
    var rig=page==='rig', list=rig?p3Parts():storeSundries(page);
    if(choice===undefined){
      var incoming=storeIncoming(page);
      if(rig)choice=incoming?incoming.key:storeAvailable(p3Tab)?p3Tab:'drill';
      else choice=incoming?list.findIndex(function(r){return r.key===incoming.key;}):0;
    }
    var row=rig?list.find(function(r){return r.id===choice;}):list[choice];
    if(!row)return;
    var key=rig?row.id:row.key, fresh=storeSealed(key);
    if(rig)p3Tab=key;
    else storeShelf=choice;
    if(fresh){
      p3.openedStock.push(key);
      saveNow('store-unlock');
    }else if(page==='exhaust' && p3Pane===page && !p3El.desk.querySelector('.store-reveal')){
      storePickExhaust(choice);
      return;
    }
    p3Open(page);
    var selected=p3El.desk.querySelector('.hc-list [aria-pressed="true"]');
    if(selected)selected.focus({preventScroll:true});
    if(fresh)storeReveal(row);
  }

  // Reuse the actual part, supply sprite or exhaust swatch. The shutter
  // sits in the detail cell only, so the rest of the store stays usable.
  function storeDeliveryArt(row){
    var key=row.id;
    if(key==='pump'||key==='recall'||key==='signal')return p3Specimen(row);
    if(key==='scoop'||key==='hull')return '<canvas width="460" height="280" class="store-rig-art"></canvas>';
    return '<canvas width="192" height="192"></canvas>';
  }
  function storeDrawDelivery(canvasEl,row){
    if(!canvasEl)return;
    var g=canvasEl.getContext('2d');
    if(canvasEl.classList.contains('store-rig-art')){
      drawShopDrill(g,upgrades.drillLevel,230,140,460,280,-.2,
        row.id==='hull'?row.level+1:upgrades.hullLevel,row.id==='scoop');
      return;
    }
    var saved=ctx;
    try{
      ctx=g;
      if(typeof row.icon==='function')row.icon(96,96,192);
      else drawUpgradeIconBig(row.id==='oil'?'pump':row.id,96,96,192,row.level+1);
    }finally{ctx=saved;}
  }
  function storeReveal(row){
    var bench=p3El.desk.querySelector('.hc-bench'), article=bench.querySelector('article');
    var selected=bench.querySelector('.hc-list [aria-pressed="true"]');
    selected.setAttribute('aria-description','Unlocked for purchase');
    var notice=document.createElement('span');
    notice.className='store-announcement';
    notice.setAttribute('role','status');
    bench.appendChild(notice);
    notice.textContent=row.name+' unlocked. Available to buy.';
    if(combatReduceMotion||window.matchMedia('(prefers-reduced-motion: reduce)').matches){
      sfxPlay('discovery',{gain:.38});
      return;
    }
    var cover=document.createElement('button');
    cover.type='button';
    cover.className='store-reveal';
    cover.setAttribute('aria-label','Show '+row.name+' details');
    var sparks='';
    for(var n=0;n<16;n++)sparks+='<i style="--angle:'+(n*22.5+7)+'deg;--travel:'+(39+n%3*8)+'%;--lag:'+(n%4*.035)+'s"></i>';
    cover.innerHTML='<span class="store-prize" aria-hidden="true">'+
      '<span class="store-dial">'+sparks+'</span>'+storeDeliveryArt(row)+'</span>'+
      '<span class="store-legend"><strong>Unlocked</strong><span>'+row.name+'</span></span>'+
      '<i class="store-door west"></i><i class="store-door east"></i>'+
      '<svg class="store-latch" viewBox="0 0 100 110" fill="none" aria-hidden="true">'+
        '<g stroke-linecap="round"><path d="M30 55V32a20 20 0 0 1 40 0V54" stroke="#111d21" stroke-width="18"/>'+
        '<path d="M30 55V32a20 20 0 0 1 40 0V54" stroke="#859699" stroke-width="12"/>'+
        '<path d="M27 52V31a20 20 0 0 1 39-6" stroke="#deede3" stroke-width="4"/></g>'+
        '<rect x="12" y="43" width="76" height="56" rx="8" fill="#a46a32" stroke="#151e22" stroke-width="5"/>'+
        '<rect x="15" y="46" width="70" height="44" rx="5" fill="#edb359"/>'+
        '<path d="M18 53v-4h64M20 87h60" stroke="#ffe5a0" stroke-width="3"/>'+
        '<path d="M46 70a8 8 0 1 1 8 0l2 11H44Z" fill="#1b2529"/></svg>';
    storeDrawDelivery(cover.querySelector('canvas'),row);
    selected.classList.add('store-opening');
    article.inert=true;
    bench.appendChild(cover);
    sfxPlay('metal-latch',{gain:.52,rate:1.08});
    cover.addEventListener('animationstart',function(e){
      if(e.animationName==='storeLift' && !mobileLandscapeBlocked)sfxPlay('discovery',{gain:.44});
    });
    function finish(){
      clearTimeout(timer);
      if(cover===document.activeElement)selected.focus({preventScroll:true});
      cover.remove();
      selected.classList.remove('store-opening');
      article.inert=false;
    }
    var timer=setTimeout(finish,4500);
    cover.addEventListener('animationend',function(e){if(e.target===cover)finish();});
    cover.onclick=finish;
  }
