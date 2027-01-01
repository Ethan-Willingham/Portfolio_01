  // Check before stopping the rig or clearing input. Opening the counter
  // never transfers cargo until the player confirms a sale.
  var storeKeep = new Set(), storeTicket = null, storeShelf = 0;
  function storeVisit(){
    if(!atStoreCounter()||!siphonAvailable()||bathFading)return;
    player.vx=player.vy=player.thrustSpool=0;
    player.thrusting=false;
    shopDoorT=1;
    storeTicket=null;
    storeKeep.clear();
    cargoManifestClearInput();
    p3Open('counter');
  }
  function storeFocus(step){
    var choices=Array.from(p3El.desk.querySelectorAll('button:not(:disabled),input')).filter(function(b){return b.offsetWidth&&!b.closest('[inert]');});
    var index=choices.indexOf(document.activeElement);
    if(choices.length)choices[(index+choices.length+step)%choices.length].focus();
  }
  function storeRows(){
    var rows=cargoManifestRows().filter(function(r){return !r.bulk;});
    var oil=Math.floor(oilGallons*LIQUID_OIL_VALUE);
    if(oil>0)rows.push({key:'oil',type:'oil',label:'Crude oil',quantity:oilGallons,unitValue:LIQUID_OIL_VALUE,total:oil});
    return rows;
  }
  function storeSale(){
    if(p3Pane!=='counter'||!atStoreCounter()||storeTicket)return;
    // Reprice the live hold, including shiny grades. Unchecked stacks stay
    // in the rig for a later sale or the boiler. Never withhold coal here.
    var rows=storeRows().filter(function(row){return !storeKeep.has(row.key);});
    var total=0,ore=0,keysSold=new Set();
    rows.forEach(function(row){
      total+=row.total;keysSold.add(row.key);
      if(row.key!=='oil')ore+=row.total;
    });
    if(!total)return;
    var beforeMill=millOpenForTrade(),beforeBath=bathsOpenForTrade();
    cargo=cargo.filter(function(unit){
      return !keysSold.has(cargoType(unit)+':'+(cargoShiny(unit)?'shiny':'regular'));
    });
    if(keysSold.has('oil'))oilGallons=0;
    money+=total;
    p3.oreSales+=ore;
    storeTicket={rows:rows,total:total,opened:!beforeBath&&bathsOpenForTrade()?'bath':!beforeMill&&millOpenForTrade()?'mill':''};
    storeKeep.clear();
    miningReset();
    saveNow('ore-sale');
    sfxPlay('sell-total');
    p3Open('counter');
  }
  function storeTabs(page){
    var tabs=[['counter','Ore counter'],['rig','Workshop']];
    if(storeHasShelf('supply'))tabs.push(['supply','Supplies']);
    if(storeHasShelf('exhaust'))tabs.push(['exhaust','Exhaust']);
    return '<div class="store-tabs">'+tabs.map(function(t){
      var badge=storeIncoming(t[0])?storeNewBadge():'';
      return '<button data-hc="store-'+t[0]+'" aria-pressed="'+(page===t[0])+'">'+t[1]+badge+'</button>';
    }).join('')+'</div>';
  }
  function storeAction(key){
    if(key==='sell'){storeSale();return;}
    if(key==='repair'){
      if(buyHullRepair()){
        storeRefreshCounter();
        p3El.desk.querySelector('[data-hc="close-shop"]').focus({preventScroll:true});
      }
      return;
    }
    if(key.indexOf('fit-')===0){storeFit(key);return;}
    if(key.indexOf('keep-')===0 && p3Pane==='counter'&&!storeTicket){
      var k=key.slice(5);
      if(storeKeep.has(k))storeKeep.delete(k);else storeKeep.add(k);
      sfxPlay('ui-click',{gain:.64,rate:storeKeep.has(k)?.92:1.07});
      storePrice();
      return;
    }
    if(key==='counter'){storeTicket=null;p3Open('counter');return;}
    if(key==='rig'||key==='supply'||key==='exhaust'){storeBrowse(key);return;}
    if(p3Pane!=='supply'&&p3Pane!=='exhaust')return;
    if(key.indexOf('pick-')===0){
      storeBrowse(p3Pane,Number(key.slice(5)));
    }
    if(key==='buy'&&atStoreCounter()){
      var item=storeSundries(p3Pane)[storeShelf];
      if(!item||storeSealed(item.key)||!item.act.enabled)return;
      var result=item.onAct();
      if(result&&result.ok){
        // Supplies go through buyUpgrade and have already played their cue.
        if(p3Pane==='exhaust')sfxPlay('ui-confirm');
        p3Message=item.name+(p3Pane==='exhaust'?' equipped.':' added.');
        p3Open(p3Pane,true);
      }
    }
  }
  function storeSundries(page){
    var items=page==='supply'?nsShelfTabItems():nsExhaustTabItems();
    return items.filter(function(r){return storeAvailable(r.key);});
  }
  function storeSundryBench(page){
    var list=storeSundries(page), row=list[storeShelf]||list[0];
    var art=page==='exhaust'?'<div class="store-test-bay"><canvas role="img"></canvas></div>':
      '<canvas class="store-stock-art" width="160" height="160" data-stock="'+storeShelf+'"></canvas>';
    return '<div class="hc-bench"><div class="hc-list">'+list.map(function(item,i){
      if(storeSealed(item.key))return storeCrateButton('store-pick-'+i,item.key);
      return '<button data-hc="store-pick-'+i+'" aria-pressed="'+(item===row)+'"><canvas width="64" height="64" data-stock="'+i+'"></canvas><span>'+item.name+'<small>'+item.sub+'</small></span><b>'+item.priceLabel+'</b></button>';
    }).join('')+storeNextDelivery(page)+'</div><article>'+art+'<div class="store-stock-info"><small>'+row.state+'</small><h3>'+row.name+'</h3><p>'+row.desc+'</p></div>'+
      '<button class="hc-buy" data-hc="store-buy" '+(!atStoreCounter()||!row.act.enabled?'disabled':'')+'>'+row.act.label+'</button><p class="hc-status" role="status">'+(p3Message||row.act.reason||'')+'</p></article></div>';
  }
  // Keep the bench, focus and scroll position intact as the player browses.
  function storePickExhaust(index){
    var desk=p3El.desk, row=storeSundries('exhaust')[index];
    p3Message='';
    desk.querySelectorAll('.hc-list button').forEach(function(button,i){
      button.removeAttribute('aria-description');
      button.setAttribute('aria-pressed',i===index?'true':'false');
      if(i===index){
        button.focus({preventScroll:true});
        button.scrollIntoView({block:'nearest',inline:'nearest'});
      }
    });
    var info=desk.querySelector('.store-stock-info'), buy=desk.querySelector('.hc-buy');
    info.querySelector('small').textContent=row.state;
    info.querySelector('h3').textContent=row.name;
    info.querySelector('p').textContent=row.desc;
    buy.disabled=!atStoreCounter()||!row.act.enabled;
    buy.textContent=row.act.label;
    desk.querySelector('.hc-status').textContent=row.act.reason||'';
    storeExhaustStart(row.exhaust);
  }
  function storeSeconds(lv){
    var model=drillModel(lv);
    return (DRILL_TIME/model.speed+model.travel+model.pause).toFixed(2);
  }
  function storeRackParts(){
    return p3Parts().filter(function(item){return ['drill','cargo','fuel'].includes(item.id);});
  }
  function storeFitKey(item){
    return 'fit-'+item.id+'-'+(item.level+1);
  }
  function storeFit(key){
    if(p3Pane!=='counter')return;
    // Match the quoted tier against live stock. An old click cannot buy its successor.
    var item=storeRackParts().find(function(row){return storeFitKey(row)===key;});
    if(!item||!p3Install(item))return;
    var name=item.id==='drill'?drillModel(item.level+1).name:item.name;
    p3Message=name+' installed for '+p3Price(item)+'.';
    storeRefreshCounter();
    var d=p3El.desk;
    var next=d.querySelector('button:enabled [data-part="'+item.id+'"]');
    (next?next.parentElement:d.querySelector('[data-hc="close-shop"]')).focus({preventScroll:true});
  }
  function storeHullOffer(){
    var price=hullRepairPrice();
    if(!price)return 'Hull 100%';
    var ready=money>=price;
    var cost=ready?'Buy '+cargoPrice(price):cargoPrice(price)+'<em>'+cargoPrice(price-money)+' short</em>';
    return '<button type="button" data-hc="store-repair"'+(ready?'':' disabled')+'>'+
      '<b>Repair hull<em>'+hullPercent()+'% → 100%</em></b><strong>'+cost+'</strong></button>';
  }
  // All offers share the wallet. Keep the receipt, scroll position and
  // unchecked ore stacks in place when a purchase changes affordability.
  function storeRefreshCounter(){
    var d=p3El.desk;
    d.querySelector('[data-store-cash]').textContent=cargoPrice(money);
    d.querySelector('.store-hull').innerHTML=storeHullOffer();
    storePaintRack();
    storePrice();
  }
  function storePaintRack(){
    var rack=p3El.desk.querySelector('.store-rack');
    rack.innerHTML='<small>Rig upgrades</small>'+storeRackParts().map(function(item){
      var id=item.id,lv=item.level,next=Math.min(lv+1,item.top);
      var label=id==='drill'?drillModel(next).name:item.name;
      var stat=id==='drill'?storeSeconds(lv)+' → '+storeSeconds(next)+' s/m':item.stat.split('   /')[0];
      var ready=p3CanInstall(item),price=p3Price(item);
      var action=ready?'Buy '+price:price;
      if(money>0&&money<item.price)action+='<em>'+cargoPrice(item.price-money)+' short</em>';
      return '<button data-hc="store-'+storeFitKey(item)+'"'+(ready?'':' disabled')+'>'+
        '<canvas data-part="'+id+'" width="88" height="88" aria-hidden="true"></canvas>'+
        '<span><b>'+label+'</b><em>'+(lv===next?'Fully upgraded':stat)+'</em></span><strong>'+action+'</strong></button>';
    }).join('');
    rack.querySelectorAll('[data-part]').forEach(function(el){
      var saved=ctx,part=el.dataset.part;
      try{
        ctx=el.getContext('2d');
        drawUpgradeIconBig(part,44,44,83,Math.min(shop[part].length,upgrades[part+'Level']+1));
      }finally{ctx=saved;}
    });
  }
  function storeNote(){
    if(!atStoreCounter())return '';
    if(p3Message&&storeTicket&&storeTicket.opened)return p3Message+'   ·   '+(storeTicket.opened==='bath'?'Bathhouse':'Sluice')+' open';
    if(storeTicket&&storeTicket.opened==='bath')return 'Bathhouse open   ·   '+(isMobile?'Tap Baths':'Press V')+' to visit.';
    if(storeTicket&&storeTicket.opened==='mill')return upgrades.scoopLevel?
      'Sluice open   ·   Scoop 30 L of pond water and land beside the high tank left of town.':
      'Sluice open   ·   Fit the Scoop for $'+shop.scoop[0]+' in the Workshop to collect pond water.';
    if(p3Message)return p3Message;
    if(cargo.length||oilGallons)return 'Choose a stack to sell.';
    if(storePreview)return 'Preview   ·   Open a NEW crate for free. This visit won’t save.';
    if(storeIncoming('rig'))return 'New crate in the Workshop. Open it for free.';
    if(!storeAvailable('scoop'))return storePartHint('scoop','Scoop');
    if(!p3.oreSales&&!p3.oldTown)return '';
    if(!millOpenForTrade()){
      if(storeTicket&&upgrades.drillLevel===1){
        var gap=shop.drill[1]-money, next=drillModel(2).name;
        return gap>0?cargoPrice(gap)+' to go for the '+next:next+' ready to fit';
      }
      return storeBalance(MILL_TRADE)+' in ore sales to reopen the sluice.';
    }
    if(ENABLE_BATH&&!bathsOpenForTrade())return storeBalance(BATH_TRADE)+' in ore sales to reopen the bathhouse.';
    return 'Ore sales   ·   '+cargoPrice(p3.oreSales);
  }
  function storeCounter(){
    var rows=storeTicket?storeTicket.rows:storeRows();
    var empty=!rows.length;
    if(empty)rows=['coal','copper','iron'].map(function(t){
      return {type:t,label:ORES[t].label,unitValue:cargoUnitValue({type:t}),specimenIndex:ledgerOreList().indexOf(t)};
    });
    var list=rows.map(function(row,i){
      var held=storeTicket||empty, oil=row.key==='oil';
      return '<button '+(held?'disabled':'data-hc="store-keep-'+row.key+'" data-value="'+row.total+'" aria-pressed="true"')+'>'+
        (held?'':'<i aria-hidden="true"></i>')+(oil?p3Icon('burst'):'<canvas width="40" height="40" data-specimen="'+i+'"></canvas>')+
        '<b>'+cargoName(row)+'</b><em>'+(empty?'each':(oil?row.quantity.toFixed(2)+' gal':row.quantity)+' × '+cargoPrice(row.unitValue))+'</em><strong>'+cargoPrice(empty?row.unitValue:row.total)+'</strong></button>';
    }).join('');
    var action=empty?'<div class="store-empty">Your cargo hold is empty</div>':storeTicket?
      '<div class="store-paid" role="status"><b>Paid</b><strong>+'+cargoPrice(storeTicket.total)+'</strong></div>':
      '<button class="hc-buy" data-hc="store-sell"></button>';
    var caption=empty?'Buying today':storeTicket?'Sale receipt':'Your haul';
    var detail=empty?'per piece':storeTicket?'Day '+p3.day:'Uncheck to keep';
    return '<div class="store-counter"><div class="store-load"><div class="store-sheet"><small>'+caption+'<span>'+detail+'</span></small><div class="store-rows">'+list+'</div>'+action+'</div></div>'+
      '<div class="store-rack"></div></div><div class="store-note" role="status"></div>';
  }
  function storePrice(){
    var price=0,ore=0,d=p3El.desk;
    d.querySelectorAll('[data-value]').forEach(function(b){
      var selected=!storeKeep.has(b.dataset.hc.slice('store-keep-'.length));
      b.setAttribute('aria-pressed',String(selected));
      if(selected){
        price+=Number(b.dataset.value);
        if(b.dataset.hc!=='store-keep-oil')ore+=Number(b.dataset.value);
      }
    });
    var btn=d.querySelector('[data-hc="store-sell"]'),note=d.querySelector('.store-note');
    if(btn){
      btn.disabled=!atStoreCounter()||!price;
      btn.textContent=price?'Sell for '+cargoPrice(price):'Select ore to sell';
    }
    if(!btn||btn.disabled){note.textContent=storeNote();return;}
    var unlock=!bathsOpenForTrade()&&ENABLE_BATH&&p3.oreSales+ore>=BATH_TRADE?'bathhouse':
      !millOpenForTrade()&&p3.oreSales+ore>=MILL_TRADE?'sluice':'';
    note.textContent=[p3Message,unlock?'Reopens the '+unlock:''].filter(Boolean).join('   ·   ');
  }
  function storePaint(page){
    var d=p3El.desk,rows=page==='counter'?(storeTicket?storeTicket.rows:storeRows()):[];
    var stock=page==='supply'||page==='exhaust'?storeSundries(page):[];
    d.querySelectorAll('[data-specimen]').forEach(function(el){
      var i=Number(el.dataset.specimen),type=['coal','copper','iron'][i];
      cargoDrawSample(el,rows[i]||{type:type,specimenIndex:ledgerOreList().indexOf(type)});
    });
    d.querySelectorAll('[data-stock],.store-front').forEach(function(el){
      var saved=ctx;
      try{
        ctx=el.getContext('2d');
        if(el.classList.contains('store-front')){
          ctx.translate(78-townStationCol(0)*TILE-TILE/2,143-DECK_ROW*TILE);
          drawStationContent(0);
        }else{
          stock[Number(el.dataset.stock)].icon(el.width/2,el.height/2,el.width*.92);
        }
      }finally{ctx=saved;}
    });
    if(page==='counter')storeRefreshCounter();
    if(page==='exhaust')storeExhaustStart(stock[storeShelf].exhaust);
  }
