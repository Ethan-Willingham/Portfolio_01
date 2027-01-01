  // Workshop stock follows the work the rig has already done.
  function p3Parts(){
    var pump=p3.pump;
    function component(id,icon,name,desc,unit) {
      var lv=upgrades[id+'Level'], cost=shop[id][lv];
      return {id:id,icon:icon,name:name,detail:desc,level:lv,top:shop[id].length,price:cost,shells:0,stat:unit};
    }
    function change(id,read,unit){
      var lv=upgrades[id+'Level'];
      return read(lv)+(lv<shop[id].length?' → '+read(lv+1):'')+' '+unit;
    }
    var items=[
      component('drill','down','Drill','',''),
      component('scoop','scoop','Scoop','Drive or fly over water, snow or a resting visitor to pick them up.',
        isMobile?'Tap Scoop to switch between tools.':'Press F to switch between tools.'),
      {id:'pump',icon:'pump',name:['Hydrojet','Frost coil','Monsoon turbine','Monsoon turbine'][pump],
       detail:['Fire a continuous stream of anything in your tank. Hold and drag to sweep material, throw a visitor or build a waterfall. Includes a first fill.',
       'Freeze water as it leaves the nozzle. Make snowbanks underground, blast a tunnel full of powder, then scoop it back up.',
       'More than twice the original discharge. Jump, then spray down to fly. Pull in whole banks of snow with the wider intake.',
       'The big turbine is fitted. Aim downward in flight and feel the thrust. Try water and snow in the same shaft.'][pump],
       stat:(isMobile ?
         ['Tap Jet   /   160 L tank','Tap the snowflake to chill   /   250 L tank','High thrust   /   380 L tank','Tap Jet to equip and the snowflake to chill'] :
         ['X to equip   /   160 L tank','C to chill   /   250 L tank','High thrust   /   380 L tank','X to equip   /   C to chill'])[pump],level:pump,top:3,price:[85,245,960][pump],shells:[0,1,2][pump]},
      {id:'signal',name:'Pearl seeker',icon:'locate',level:p3.signal,top:1,price:130,shells:1,
        detail:'A school of luminous motes drifts out of the lamp, pointing through the rock toward the next lost pearl. Follow the current.',
        stat:'Underground   /   Always active'},
      {id:'recall',name:'Rescue winch',icon:'line',level:p3.recall,top:1,price:420,shells:1,
        detail:'Pull your rig back to the depot with every last piece of ore. On solid ground, leave a line behind. Ride it or revisit a discovery from M. The winch catches you if you run dry underground.',
        stat:isMobile?'Tap Return   /   20 s cooldown':'U to return   /   20 s cooldown'},
      component('fuel','burst','Fuel tank','Carry more diesel between visits to town. Fill the larger tank at the pumps.',change('fuel',getMaxFuel,'L')),
      component('cargo','cargo','Cargo bay','Bring more ore home on each trip.'+(millOpenForTrade()?' Soil travels in a separate bin.':''),change('cargo',getMaxCargo,'ore slots')+(millOpenForTrade()?'   /   '+change('cargo',paydirtCapacity,'scoops'):'')),
      component('booster','arrow','Lift engines','Climb faster and brake harder. Tier '+shop.booster.length+' lets you escape the atmosphere and fly to the Moon.',change('booster',function(lv){return Math.round(100*getBoosterThrustMult(lv))+'%';},'thrust')),
      component('dive','dive','Downward thrusters','Hold down in midair to descend faster. Keep holding to drill on landing.','Works in the mine and on the Moon'),
      component('hull','gear','Hull plating','Reinforce the cabin for hard landings deep underground. Park at the store for free repairs.',change('hull',getMaxHull,'hull strength')),
      component('vert','line','Roof drill','Hold thrust against rock to cut a new shaft upward. Useful if the way home is blocked.','Thrust into a ceiling'),
      component('heat','sun','Heated drill','A heating coil fits your current head and stays on when you upgrade. It cuts through permafrost and methane ice.','Ice at 200–270 and 760–990 m'),
      component('shield','prism','Heat shield','Between 270 and 550 m, the first shield blocks 60% of the heat. The second stops heat damage entirely.',change('shield',function(lv){return [8,3.2,0][lv];},'hull lost per second'))];
    if(ENABLE_OIL){
      var oil=upgrades.pumpLevel||0;
      items.push({id:'oil',name:'Oil pump',icon:'burst',detail:'Draw in crude and sell it at the store.',
        stat:[0,24,58,120][Math.min(3,oil+1)]+' gal',price:shop.pump[oil],shells:0,level:oil,top:3});
    }
    var stock=['drill','cargo','fuel','scoop','hull','pump','signal','booster','recall','dive','vert','oil','heat','shield'];
    return stock.filter(storeAvailable).map(function(id){return items.find(function(item){return item.id===id;});}).filter(Boolean);
  }
  function p3Price(row) {
    return row.level>=row.top?'Fitted':'$'+row.price.toLocaleString('en-US')+(row.shells?' + '+row.shells+' shell'+(row.shells===1?'':'s'):'');
  }
  // The counter and Workshop quote the same stock and fit one level at a time.
  function p3CanInstall(item) {
    return !storeSealed(item.id) && item.level<item.top && money>=item.price && p3.shells>=item.shells && atStoreCounter();
  }
  function p3Install(item) {
    if(!p3CanInstall(item))return false;
    var id=item.id;
    money-=item.price;p3.shells-=item.shells;
    if(id==='pump'){
      p3.pump++;
      siphon.capacity=P3_TANK_CAPACITIES[p3.pump];
      if(p3.pump===1){
        siphon.tank[0]+=Math.min(P3_FIRST_FILL,siphon.capacity-siphonTotal());
        if(siphon.tank[0])siphon.selected=0;
      }
      if(!p3Jet.armed)p3ToggleJet(true);
      p3Jet.cooling=p3.pump===2;
    } else if(id==='recall'||id==='signal')p3[id]=1;
    else {
      upgrades[(id==='oil'?'pump':id)+'Level']++;
      maxFuel=getMaxFuel();maxCargo=getMaxCargo();player.hull=getMaxHull();
    }
    sfxPlay('ui-confirm');saveNow('outfit');
    return true;
  }
  function p3Buy() {
    if(p3Pane!=='rig')return;
    var item=p3Parts().find(function(i){return i.id===p3Tab;});
    // Inspecting a future head never authorises a different purchase.
    if(!item || (item.id==='drill'&&p3DrillViewed!==item.level+1))return;
    if(!p3Install(item))return;
    if(item.id==='drill'){
      var level=upgrades.drillLevel;
      p3Message=drillModel(level).name+' installed. '+storeSeconds(item.level)+' → '+storeSeconds(level)+' s/m in topsoil.';
      p3Open('rig',true,level);
      return;
    }
    // Keep the offer that was purchased. The live row now quotes the next
    // level, which can have a different name, price and effect.
    var effect=item.stat;
    if(item.id==='pump')effect=p3.pump===2?'Chiller on. Hold to spray snow.':isMobile?'Drag to spray. Tap Jet to stow.':'Hold to spray. X stows the nozzle.';
    if(item.id==='dive')effect='Hold Down in midair to dive.';
    if(item.id==='booster' && lunarLaunchReady())effect='Climb to '+LUNAR_CROSSING+' m to reach the Moon.';
    p3Message=item.id==='scoop'?'Scoop installed.':item.name+' installed. '+effect;
    p3Open('rig',true,null,item);
  }
  // A purchase, winch or placement supplies its own closing sound.
  function p3Close(quiet) {
    if(p3Pane==='valley')valleyMapRelease();
    storeTicket=null;storeKeep.clear();p3EarthOrder=null;
    watchPlan=null;p3El.desk.classList.remove('placing');
    p3Pane='';p3El.desk.hidden=true;p3El.desk.innerHTML='';p3Message='';
    p3El.game.hidden=false;
    syncViewportKeys();
    p3LastHud=0;lastTime=performance.now();simDebt=0;
    Object.keys(keys).forEach(function(key){keys[key]=false;});
    canvas.focus({preventScroll:true});
    if(!quiet)sfxPlay('ui-open',{rate:.85,gain:.51});
  }
  function p3Specimen(row) {
    // A copperplate drawing of the actual equipment in the shop window.
    var id=row.id,blue=(id==='pump'&&p3.pump>0)||id==='signal',color=blue?'#9fe6da':'#f3c579';
    var spinner='<circle cx="160" cy="74" r="48" stroke="#597675" fill="none" stroke-dasharray="2 5"/>';
    var art='';
    if(id==='pump'){
      var ribs='';
      for (var i=0;i<6;i++)ribs+='<rect x="'+(130+i*7)+'" y="58" width="4" height="32" rx="1" fill="#e8bc77"/>';
      art='<g transform="rotate(-12 160 75)"><path d="M118 83v23q0 16 16 16h21q16 0 16-16V94" fill="none" stroke="#182025" stroke-width="13"/><path d="M118 83v23q0 16 16 16h21q16 0 16-16V94" fill="none" stroke="#9ab6b0" stroke-width="6"/><rect x="76" y="64" width="155" height="22" rx="3" fill="#a96b3d"/><path fill="#467173" d="M80 54h28l13 9v24l-13 9H80l-8-9V63Z"/><circle cx="96" cy="75" r="14" fill="#1d3038"/><path d="M96 75l7-6" stroke="#ecae62" stroke-width="3"/><circle cx="96" cy="75" r="3" fill="#fede9d"/><rect x="123" y="54" width="69" height="41" rx="4" fill="#594031"/>'+ribs+'<rect x="174" y="51" width="11" height="46" rx="3" fill="#7eb6ad"/><path d="M192 60h30l16 9v11l-16 10h-30Z" fill="#728c8b"/><path d="M196 67h25l11 6h-36Z" fill="#bedbd0"/><rect x="233" y="64" width="11" height="22" fill="#ecc06e"/><g stroke="'+color+'" stroke-width="2" stroke-dasharray="4 4"><path d="M249 71l29-5M249 75h39M249 79l29 5"/></g></g>';
    }else{
      var paths=p3Icons[row.icon]||p3Icons.gear;
      art='<g transform="translate(121 35)scale(3.25)" fill="#1d3339" stroke="'+color+'" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round"><path d="'+paths+'"/></g>';
    }
    return '<svg class="hc-plate" viewBox="0 0 320 148" aria-hidden="true" fill="none" stroke="#172326" stroke-width="1.6"><path d="M12 74H308 M160 10V138" stroke="#415a5a" stroke-dasharray="4 4"/>'+spinner+art+'</svg>';
  }
  // The workbench is a catalogue, with a single installable head. Browsing
  // never changes the fitted level, consumes money or moves the game clock.
  var p3DrillViewed = 0;
  function p3DrillBench(row,tier) {
    var fitted=row.level, next=Math.min(row.top,fitted+1);
    var selected=p3DrillViewed=tier>=1&&tier<=row.top?tier:next;
    var current=drillModel(fitted), model=drillModel(selected);
    var upgrade=selected===fitted+1, locked=selected>fitted+1;
    function stage(level,title) {
      var tool=drillModel(level);
      return '<div><small>'+title+' · Tier '+level+'</small>'+
        '<canvas data-assembly="'+level+'" width="460" height="280" role="img" aria-label="Miner with '+tool.name+(upgrades.heatLevel?' and heating coil':'')+'"></canvas>'+
        '<h3>'+tool.name+'</h3><span>'+storeSeconds(level)+' s / m in topsoil</span></div>';
    }
    var rigs=stage(fitted,'Fitted');
    if(selected!==fitted)rigs+=p3Icon('arrow')+stage(selected,locked?'Locked':upgrade?'Next':'Owned');
    var rack='';
    var last=millOpenForTrade()?row.top:Math.min(row.top,fitted+1);
    for(var t=1;t<=last;t++) {
      var title='Tier '+t+' · '+drillModel(t).name+(t===fitted?' · Fitted':t<fitted?' · Owned':' · $'+shop.drill[t-1].toLocaleString('en-US'));
      rack+='<button type="button" data-hc="drill-'+t+'" aria-pressed="'+(t===selected)+'" aria-label="'+title+'" title="'+title+'"'+
        (t===fitted?' aria-current="true"':'')+'><canvas data-head="'+t+'" width="90" height="90" aria-hidden="true"></canvas><b>'+t+'</b></button>';
    }
    var price='$'+shop.drill[selected-1].toLocaleString('en-US');
    var shortage=row.price-money, issue='';
    var command='order', label='Install  ·  '+price, disabled=true;
    if(upgrade){
      if(shortage>0)issue='$'+shortage.toLocaleString('en-US')+' more needed.';
      else disabled=false;
    }else if(locked)label='Requires tier '+(selected-1)+'  ·  '+price;
    else if(fitted===row.top)label=selected===fitted?'Fully upgraded':'Already owned';
    else {command='drill-'+next;label='View '+drillModel(next).name;disabled=false;}
    var gain=Math.round((model.speed/current.speed-1)*100);
    var extra=model.ores.length?'Unlocks '+model.ores.join(', '):
      selected===row.top&&selected===fitted?'All ore tiers unlocked':
      selected===1?'Starting drill':
      selected===fitted?'Tier '+fitted+' of '+row.top:(gain>0?'+':'')+gain+'% cut speed';
    return '<article class="hc-drill"><div class="hc-preview">'+
      '<div class="hc-drill-stage">'+rigs+'</div>'+
      '<div class="hc-drill-rack" role="group" aria-label="Preview drill tiers">'+rack+'</div>'+
      '<div class="hc-drill-copy"><p>'+model.feature+'</p><strong>'+extra+'</strong></div>'+
      '</div><div class="hc-drill-order"><button class="hc-buy" data-hc="'+command+'" '+(disabled?'disabled':'')+'>'+label+'</button>'+
      '<p class="hc-status" role="status">'+[p3Message,issue].filter(Boolean).join(' ')+'</p></div></article>';
  }

  // Both samples wear the player's current drill. Pass the finish to the
  // renderer so the next plate can be tried on without touching the save.
  function p3HullPreview(row, installed) {
    function sample(level, title) {
      var name = hullFinish(level).name;
      return '<div><small>'+title+' · Tier '+level+'</small>'+
        '<canvas data-assembly="'+upgrades.drillLevel+'" data-hull="'+level+'" width="460" height="280" role="img" aria-label="'+name+' hull with '+drillModel(upgrades.drillLevel).name+'"></canvas>'+
        '<h3>'+name+'</h3><span>'+getMaxHull(level)+' hull strength</span></div>';
    }
    var rigs = sample(row.level,'Fitted');
    if (!installed && row.level < row.top) rigs += p3Icon('arrow') + sample(row.level+1,'Next');
    return '<div class="hc-drill-stage">'+rigs+'</div>'+
      '<div class="hc-drill-copy"><p>'+row.detail+'</p><strong>Heavier plating reinforces the frame and tracks. Tier 5 adds a retractable roof guard.</strong></div>';
  }

  function p3ScoopPreview(row) {
    var tier=upgrades.drillLevel;
    function sample(scoop) {
      var name=scoop?'Scoop':drillModel(tier).name;
      return '<div><small>'+(scoop?'Collect':'Mine')+'</small>'+
        '<canvas data-assembly="'+tier+'"'+(scoop?' data-scoop':'')+' width="460" height="280" role="img" aria-label="Miner with '+name+'"></canvas>'+
        '<h3>'+name+'</h3></div>';
    }
    return '<div class="hc-drill-stage">'+sample(false)+p3Icon('arrow')+sample(true)+'</div>'+
      '<div class="hc-drill-copy"><p>'+row.detail+'</p><strong>'+row.stat+'</strong></div>';
  }

  function p3DrawDrills() {
    var bench=p3El.desk.querySelector('.hc-drill');
    bench.querySelectorAll('[data-head]').forEach(function(el){
      drawDrillHead(el.getContext('2d'),+el.dataset.head,45,45,41,-0.2);
    });
    var tools=bench.querySelectorAll('[data-assembly]');
    var animate=!combatReduceMotion&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var start=performance.now();
    // A short spin test on the bench. The same cutter and ram are on the rig.
    function paint(now) {
      if(!bench.isConnected)return;
      var t=animate?Math.max(0,Math.min(1,(now-start)/1500)):0;
      var turn=t*t*(3-2*t);
      tools.forEach(function(el){
        var g=el.getContext('2d'),level=+el.dataset.assembly;
        g.clearRect(0,0,el.width,el.height);
        var scoop=el.hasAttribute('data-scoop');
        var spin=scoop?turn*12:turn*drillModel(level).spin*0.6-0.2;
        drawShopDrill(g,level,el.width/2,el.height/2,el.width,el.height,spin,el.dataset.hull,scoop);
      });
      if(animate&&t<1)requestAnimationFrame(paint);
    }
    paint(start);
  }
  function p3Bench(tier,installed){
    var list=p3Parts(),row=list.find(function(r){return r.id===p3Tab;});
    if(!row||storeSealed(row.id)){p3Tab='drill';row=list[0];}
    var fitted=row.level===row.top,needed=Math.max(0,row.shells-p3.shells),cash=Math.max(0,row.price-money);
    var issue=fitted?'':needed?'Earn '+needed+' more shell'+(needed>1?'s':'')+' at the baths.':cash?'$'+cash.toLocaleString('en-US')+' more needed.':'';
    var left='<div class="hc-bench"><div class="hc-list">'+list.map(function(r){
      if(storeSealed(r.id))return storeCrateButton('part-'+r.id,r.id);
      var selected=r.id===p3Tab, showing=selected&&installed;
      return '<button data-hc="part-'+r.id+'" aria-pressed="'+selected+'">'+p3Icon(r.icon)+'<span>'+(showing?installed.name:r.name)+'<small>'+('●'.repeat(r.level)+'○'.repeat(r.top-r.level))+'</small></span><b>'+(showing?'Fitted':p3Price(r))+'</b></button>';
    }).join('')+storeNextDelivery('rig')+'</div>';
    if(row.id==='drill')return left+p3DrillBench(row,tier)+'</div>';
    var preview=installed||row, viewNext=installed&&!fitted;
    var command=viewNext?'part-'+row.id:'order';
    var label=fitted?'Fully fitted':viewNext?'View '+(row.id==='pump'?row.name:'level '+(row.level+1)):'Install  ·  '+p3Price(row);
    var category=row.id==='pump'?'Pressure tools':row.id==='signal'||row.id==='recall'?'Shellworks':'Workshop';
    var assembly=row.id==='hull'||row.id==='scoop';
    var art=row.id==='scoop'?p3ScoopPreview(row):row.id==='hull'?p3HullPreview(row,installed):p3Specimen(preview)+
      '<div class="over">'+category+'   /   '+row.level+' of '+row.top+' fitted</div><h3>'+preview.name+'</h3><p>'+preview.detail+'</p>'+
      '<div class="hc-stat">'+(installed&&row.id!=='pump'&&row.id!=='dive'?'':preview.stat)+'</div>';
    return left+(assembly?'<article class="hc-drill">':'<article>')+'<div class="hc-preview">'+art+'</div>'+
      '<div class="hc-part-order"><button class="hc-buy" data-hc="'+command+'" '+(fitted||(!viewNext&&issue)?'disabled':'')+'>'+label+'</button>'+
      '<p class="hc-status" role="status">'+(p3Message||issue)+'</p></div></article></div>';
  }
  var p3EarthOrder = null;
  function p3EarthAction(key) {
    if (!atStoreCounter()||!millOpenForTrade()) return;
    if (key==='earth') {
      if(p3Pane!=='counter'&&p3Pane!=='rig')return;
      if (!paydirtRawCount()) return;
      p3EarthOrder={part:p3Pane==='rig'?p3Tab:'', id:''};
      p3Open('earth');
      return;
    }
    var o=p3EarthOrder;
    if (!o || p3Pane!=='earth') return;
    if (key.indexOf('earth-type-')===0) {
      var id=key.slice(11);
      if (paydirtRawCount(id)) {o.id=id;p3Open('earth');}
    } else if (key==='earth-less'||key==='earth-more') {
      var input=p3El.desk.querySelector('[data-scoops]');
      input.valueAsNumber+=key==='earth-less'?-1:1;
      p3EarthQuote();
    } else if (key==='earth-sell'||key==='earth-back') {
      var paid=0;
      if (key==='earth-sell') {
        if (o.revision!==paydirt.revision) {p3Open('earth');return;}
        paid=paydirtSellRaw(o.id,o.amount);
        if (!paid) return;
        sfxPlay('sell-total');
      }
      p3EarthOrder=null;
      var receipt=paid?'Sold '+o.amount.toLocaleString('en-US')+(o.amount===1?' scoop':' scoops')+'   +$'+paid.toLocaleString('en-US'):'';
      if (o.part) {
        p3Message=receipt;
        p3Open('rig',true);
      } else {
        storeTicket=null;
        p3Message=receipt;
        p3Open('counter',true);
      }
    }
  }
  function p3EarthQuote() {
    var o=p3EarthOrder,d=p3El.desk;
    var slider=d.querySelector('[data-scoops]');
    var n=o.amount=slider.valueAsNumber;
    var keep=paydirtRawCount()-n;
    d.querySelector('[data-quantity]').textContent=n.toLocaleString('en-US')+(n===1?' scoop':' scoops');
    d.querySelector('[data-keep]').textContent=keep.toLocaleString('en-US')+' kept';
    d.querySelector('[data-hc="earth-less"]').disabled=n<=1;
    d.querySelector('[data-hc="earth-more"]').disabled=n>=slider.max;
    d.querySelector('[data-hc="earth-sell"]').textContent='Sell for $'+(n*EARTH_OFFER).toLocaleString('en-US');
  }
  function p3EarthBench() {
    var o=p3EarthOrder,total=paydirtRawCount(),max=paydirtRawCount(o.id);
    var item=o.part&&p3Parts().find(function(r){return r.id===o.part;});
    var short=item&&item.price-money;
    // From Outfit, suggest only enough to afford the part being inspected.
    var n=short>0?Math.min(max,Math.ceil(short/EARTH_OFFER)):max;
    o.revision=paydirt.revision;
    var materials=PAYDIRT_TYPES.filter(function(t){return paydirtRawCount(t.id)>0;});
    if (materials.length===1) o.id=materials[0].id;
    else materials.unshift({id:'',name:'Mixed load',depth:'Shallowest first'});
    var selection=materials.find(function(t){return t.id===o.id;});
    var list=materials.map(function(t){
      return '<button data-hc="earth-type-'+t.id+'" aria-pressed="'+(t===selection)+'">'+
        (t.id?'<i style="background:'+t.color+'"></i>':p3Icon('cargo'))+
        '<span>'+t.name+'<small>'+t.depth+'</small></span><b>×'+paydirtRawCount(t.id).toLocaleString('en-US')+'</b></button>';
    }).join('');
    var note=short>0?item.name+' '+p3Price(item):paydirtUsed()+paydirtStored()>total?'Tailings stay at the mill.':'';
    return '<div class="hc-bench"><div class="hc-list">'+list+'</div>'+
      '<article><small>Store · $'+EARTH_OFFER+' per scoop</small><h3>'+selection.name+'</h3>'+
      '<p>Take cash now, or wash the earth for minerals and spillway water.'+
      (o.id?'':' The buyer takes shallow earth first.')+'</p>'+
      '<div class="earth-numbers"><b data-quantity></b><span data-keep></span></div>'+
      '<div class="earth-amount"><button data-hc="earth-less" aria-label="Sell one fewer scoop">−</button>'+
      '<input type="range" data-scoops min="1" max="'+max+'" value="'+n+'" aria-label="Scoops to sell">'+
      '<button data-hc="earth-more" aria-label="Sell one more scoop">+</button></div>'+
      '<button class="hc-buy" data-hc="earth-sell"></button>'+
      (note?'<p class="hc-status">'+note+'</p>':'')+'</article></div>';
  }
  function p3FieldBook() {
    var repairTip='<h4>Hull repair</h4><p>Park under the wrench at the red store. The welder repairs your hull for free. Wait for 100% or open the store to finish right away.</p>';
    var scoopTip=upgrades.scoopLevel?(isMobile?'Tap Scoop to swap tools.':'F swaps the drill and Scoop.'):
      !storeAvailable('scoop')?storePartHint('scoop','Scoop'):'The Workshop sells the Scoop for $'+shop.scoop[0]+'. '+(isMobile?'Tap Scoop':'Press F')+' to switch tools.';
    var sluiceTip=millOpenForTrade()?'<h4>The sluice</h4><p>Dirt tracks scoops on board. Tank shows the whole load. Scoop pond water until the blue reaches the white mark, then land on the high grate left of town. '+
      (isMobile?'Hold the fill button':'Hold P')+' to move water from the miner to the sluice. Watch the blue gauges. At 30 L, release and set the valve. '+
      (isMobile?'Tap Start water, then hold the dump button':'Tap P to start water, then hold P')+' to feed dirt. The amber gauge shows scoops left. Release to stop. Choose Clean out, then Collect. The pump reuses the water.</p>':'';
    if(!bathsOpenForTrade()&&!hollowsFound()&&!p3.oldTown)return '<div class="hc-pages starter"><article><small>First trips</small><h3>Follow the seam</h3>'+
      (isMobile?'<p>Hold down on the pad to dig. Slide left or right to follow a seam. Hold up to fly back.</p>':
      '<p>Hold S to bore down. Hold A or D against a wall to follow ore sideways. Hover over exposed ore to see its price. Space flies you back up.</p>')+
      '<h4>The red store</h4><p>Fly east from the shaft and land by the doors. '+(isMobile?'Tap Store.':'Press E or click Store.')+' Check the price of each stack, sell the haul, then compare parts. The '+drillModel(2).name+' costs '+cargoPrice(shop.drill[1])+'. The '+drillModel(DRUM_TIER).name+' comes at tier '+DRUM_TIER+'.</p>'+
      repairTip+'<h4>Fuel</h4><p>Park under the pumps farther east for a free fill. The mark on the fuel gauge estimates what you need to fly home.</p></article>'+
      '<article><small>Notebook</small>'+p3Btn('valley','Valley map','map','M')+'<h4>Explore</h4><p>'+scoopTip+' Drive over water or snow to collect it. '+(isMobile?'Tap Dump to empty the tank. Tap Air and drag to blow powder or smoke.':'Right click to dump the tank. Hold Shift to blow air. Z changes the zoom.')+'</p>'+
      sluiceTip+
      '<h4>Town</h4><p>'+(!millOpenForTrade()?millClosedHint():bathsClosedHint())+' Upgrades never reduce your sales total.</p></article></div>';
    var h=hollowsNext();
    var diveTip=upgrades.diveLevel?'Hold down in midair to descend faster.':storeAvailable('dive')?'Downward thrusters are sold at the red store.':storePartHint('dive','downward thrusters');
    var page='<div class="hc-pages"><article><small>Field notes</small> '+p3Btn('valley','Valley map','map','M')+'<h3>'+(h?(h.visited?h.name:'Rumors from the mine'):'The six pearls')+'</h3>'+
      '<p>'+(h?(h.visited?h.note:h.rumor):'Open M. Look under the split ice on the western ridge, the tree to the east, and the old floor below town.')+'</p>'+
      '<div class="hc-sites">'+hollowsSites.map(function(site){
        var known=site.visited||site.found;
        return '<div class="'+(site.found?'found':site===h?'next':'')+'"><b>'+(site.found?'◆':'◇')+'</b> '+
          (known?site.name:site.traced?'Mineral trail':'Uncharted')+'<span>'+(known?site.depth+' m':'—')+'</span></div>';
      }).join('')+'</div>'+
      '<div class="hc-stat">'+hollowsFound()+' of '+hollowsSites.length+' pearls  ·  '+bathServed+' guests bathed</div>'+
      lunarLog()+
      (p3.archive.length?'<p>Last guests   '+p3.archive.slice(-4).map(function(a){return a.name;}).join('  ·  ')+'</p>':'')+'</article><article>'+
      (isMobile?
      '<h4>Drive & explore</h4><p>Hold down on the pad to dig, slide sideways to follow ore and hold up to fly. '+diveTip+' If you get stuck, tap Get home in this journal.</p>'+
      '<h4>Bring it home</h4><p>Land by the red store and tap Store to sell ore or raw dirt, buy parts or restock. Refuel at the pumps.</p>'+repairTip+sluiceTip+
      '<h4>Trace a route</h4><p>Tap Valley map to see your tunnels. With a winch fitted, tap Return on a ledge to leave a line. Ride back down from the map in town.</p>'+
      '<h4>Play with water</h4><p>'+scoopTip+' Drive over water, snow or a resting visitor. Tap the tank to switch chambers. Tap Dump to launch or equip a Jet and drag to spray. Tap Air and drag to push a wave across a pond.</p>'+
      '<h4>Collect shells</h4><p>Every pearl gives a shell. Tap Baths in town to try the boiler and the tubs. Keep at least 40 L at 30–48°C for guests.</p></article></div>':
      '<h4>Drive & explore</h4><p>A / D to drive, Space or W to fly. Hold S or Down to dig on contact. '+diveTip+' Hold toward rock to drill. Drag a soft slime by its skin and let go to throw. Z changes the zoom. Stuck? Use Get home in this journal.</p>'+
      '<h4>Bring it home</h4><p>Land at the red store and press E. Sell ore and raw dirt or buy parts. Keep coal for the baths. The pumps farther right give free fuel. Y opens the spillway.</p>'+repairTip+sluiceTip+
      '<h4>Trace a route</h4><p>M maps your tunnels. Every pearl gives a shell. Fit the rescue winch, then press U on a ledge to lift your haul home. In town open M to ride back. A rescue in midair keeps the previous ledge. The red shop sells charges. Press 1 or 2 to drop one and back away.</p>'+
      (valley&&(valley.found.nursery||valley.found.turbine||valley.found.crossed)?'<h4>What the rig learned</h4><p>'+(valley.found.mend?'Rest against any soft slime underground to repair the hull. ':'Touch a slime in the Shell Beds. ')+(valley.found.turbine?'Dip into water underground to refill the tank. ':'')+(valley.found.crossed?'Starfall protects you from hard landings.':'')+'</p>':'')+
      '<h4>Play with water</h4><p>'+scoopTip+' Drive over water, snow or a resting visitor. R switches tanks. Right click to dump and launch. X equips a purchased Hydrojet. Hold Shift to aim the air hose. Dig into wet rock to tap a spring.</p>'+
      '<h4>Collect shells</h4><p>Press V in town. Fill the tub (W), add coal (C) and light the fire (F). Pump the bellows (B) for extra heat. Guests jump in at 30–48°C with at least 40 L of water. Drag them or stir the water. After '+BATH_VISIT.seconds+' seconds of soaking, each new guest pays $'+BATH_VISIT.pay+' and a shell, even while you mine.</p>'+
      '<div class="hc-stat">I   Cargo   ·   H   Hide HUD'+(p3.signal?'   ·   N   Pearl bearing':'')+'   ·   Esc   Pause</div></article></div>');
    return page;
  }
  function p3Open(page,keep,tier,installed){
    if(!p3UI || bathMode || !siphonAvailable() || bathFading)return;
    var trading=['counter','rig','supply','exhaust'].includes(page);
    var atStore=atStoreCounter();
    if((trading||page==='earth')&&!atStore)return;
    if(page==='earth'&&(!p3EarthOrder||!millOpenForTrade()))return;
    if((page==='supply'||page==='exhaust')&&!storeHasShelf(page))return;
    // Opening the store parks the rig and freezes the street. Finish the
    // free service here, even when a tool opens the Workshop directly.
    if(trading&&player.hull>0&&player.hull<getMaxHull()){
      player.vx=player.vy=player.thrustSpool=0;
      player.thrusting=false;
      finishHullRepair();
    }
    if(!keep)p3Message='';
    if(!trading&&page!=='earth'){storeTicket=null;storeKeep.clear();}
    if(!p3Pane) {
      Object.keys(keys).forEach(function(k){keys[k]=false;});
      if(typeof releaseFieldTouch==='function')releaseFieldTouch();
      surfaceSlimeGrabEnd(undefined,true);
      sfxPlay('ui-open',{gain:.65});
    }
    var scroll=p3El.desk.querySelector('.hc-list');
    var y=scroll?scroll.scrollTop:0;
    if(p3Pane==='valley')valleyMapRelease();
    p3Pane=page;p3El.game.hidden=true;p3El.desk.hidden=false;
    syncViewportKeys();
    watchPlan=null;p3El.desk.classList.remove('placing');
    if(watchRun){watchRun.held=false;watchRun.press=0;}
    if(page==='defense'){watchDesk();return;}
    var title=page==='tow'?'Recovery truck':page==='book'?'Field journal':page==='weather'?'Sky & weather':'Outfit the rig';
    var inner=page==='tow'?'<div class="hc-front"><p>Return to town and repair the rig? You’ll leave your cargo and loose dirt behind. The tow costs $'+salvageFee(money)+' (10% of your cash, up to $'+SALVAGE_FEE_CAP+'). You keep your gear, shells and discoveries.</p><div>'+p3Btn('close-tow','Cancel','close')+p3Btn('tow-back','Tow me home','line')+'</div></div>':page==='book'?p3FieldBook():page==='weather'?
      '<div class="hc-front hc-sky"><small>Weather</small><div>'+
      p3Btn('weather-clear','Clear','sun')+p3Btn('weather-rain','Rain','weather')+p3Btn('weather-storm','Thunder','storm')+p3Btn('weather-snow','Snow','snow')+p3Btn('weather-squall','Squall','wind')+'</div>'+
      '<small>Wind  /  24-second gusts</small><div>'+p3Btn('wind-west','Blow west','west')+p3Btn('wind-auto','Natural','wind')+p3Btn('wind-east','Blow east','arrow')+'</div>'+
      '<small>Time of day</small><div>'+p3Btn('dawn','Sunrise','sun')+p3Btn('dusk','Sunset','moon')+'</div>'+
      '<p>'+(isMobile?'Tap Air and drag':'Hold Shift and aim the air hose')+' to blow snow, smoke and water around your rig.</p></div>':page==='earth'?p3EarthBench():page==='counter'?storeCounter():page==='supply'||page==='exhaust'?storeSundryBench(page):page==='rig'?p3Bench(tier,installed):'';
    if(page==='valley'){
      title='Valley map';inner=valleyBook();
      if(valley){
        valleyPlot(title,inner);
        return;
      }
    }
    if(page==='earth') title='Earth buyer';
    if(trading)title='Station Store';
    var storeLink=atStore&&!trading&&page!=='earth'?p3Btn('rig','Store','gear','G'):'';
    var offer=(page==='rig'||page==='counter')&&millOpenForTrade()&&paydirtRawCount()?
      p3Btn('earth','Sell earth · '+paydirtRawCount(),'cash'):'';
    var nav=page==='earth'?p3Btn('earth-back','Back','west'):page==='book'?
      p3Btn('hints',p3.hints?'Hide tips':'Show tips','eye')+p3Btn('catalog','Collection','prism')+storeLink+(!p3Town()?p3Btn('rescue','Get home','line'):''):
      trading?offer+(page==='counter'&&storeTicket&&(cargo.length||oilGallons)?p3Btn('store-counter','Remaining haul','cargo'):'')+
        (page==='counter'?p3Btn('close-shop','Back to rig','west','Esc'):p3Btn('store-counter','Back to counter','west')):
      p3Btn('book','Journal','map','J')+storeLink;
    var shells=bathsOpenForTrade()||p3.shells?p3Icon('shell')+p3.shells:'';
    var footerStatus=!saveLastOk?'Save failed':(trading||page==='earth')?'':GAME_VERSION;
    var front=trading?'<canvas class="store-front" width="156" height="148" aria-hidden="true"></canvas>':'';
    var service=trading&&player.repairedUntil>p3.played?'<b class="store-repair" role="status">'+p3Icon('gear')+'Hull repaired · Free</b>':'';
    p3El.desk.innerHTML='<div class="hc-window '+page+(trading?' trading':'')+'" role="dialog" aria-modal="true" aria-label="'+title+'"><header>'+front+'<h2>'+title+'</h2>'+service+'<span data-store-cash>'+cargoPrice(money)+'</span>'+shells+p3Btn('close','','close','','Close [Esc]')+'</header>'+
      (trading?storeTabs(page):'')+inner+'<footer>'+nav+(footerStatus?'<span>'+footerStatus+'</span>':'')+'</footer></div>';
    if(trading)storePaint(page);
    if(page==='earth'){
      p3El.desk.querySelector('[data-scoops]').addEventListener('input',p3EarthQuote);
      p3EarthQuote();
    }
    var nc=p3El.desk.querySelector('.hc-list');
    if(nc){
      nc.scrollTop=y;
      var selectedPart=nc.querySelector('[aria-pressed="true"]');
      if(selectedPart)selectedPart.scrollIntoView({block:'nearest',inline:'nearest'});
    }
    var target=page==='counter'?p3El.desk.querySelector('[data-hc="store-sell"]:enabled,[data-hc="store-counter"]:not([aria-pressed])'):null;
    if(installed){
      target=selectedPart;
      p3El.desk.querySelector('.hc-part-order .hc-status').scrollIntoView({block:'nearest',inline:'nearest'});
    }
    if(page==='rig'&&(p3Tab==='drill'||p3Tab==='hull'||p3Tab==='scoop'))p3DrawDrills();
    if(page==='rig'&&p3Tab==='drill'){
      var active=p3El.desk.querySelector('.hc-drill-rack [aria-pressed="true"]');
      if(active&&active.parentElement.scrollWidth>active.parentElement.clientWidth)active.scrollIntoView({block:'nearest',inline:'nearest'});
      if(tier)target=active;
    }
    (target||p3El.desk.querySelector('[data-hc="close"]')).focus({preventScroll:true});
  }
  // A read-only playtest summary for smoke tests and bug reports.
  window.__creek={info:function(){
    return !p3?null:{version:GAME_VERSION,pearls:hollowsFound(),shells:p3.shells,guests:bathServed,jet:p3.pump,signal:p3.signal,winch:p3.recall,
      door:p3Pane,room:bathMode?'baths':'field',temp:Math.round(bathThermalTemperature()*10)/10,litres:Math.floor(bathWater/100),
      oreSales:p3.oreSales,mill:millOpenForTrade(),baths:bathsOpenForTrade(),bulk:paydirtUsed()+paydirtStored(),slimes:jelloBodies.filter(function(b){return b.surfaceSlime;}).map(function(b){return b.surfaceSlime.id;}),weather:rain.climate.kind};
  }};
